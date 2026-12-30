"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  extractAgentIds,
  extractFamilies,
  extractModelIds,
  familyOf,
  isVersionedModelId,
  selectReviewerModel,
} = require("./models");

const COMMENT_MARKER = "<!-- pr-review-hook -->";
const PERSONAL_OWNER = "faine1996";
const CURSOR_API = process.env.CURSOR_API_BASE || "https://api.cursor.com";
const FETCH_ATTEMPTS = 3;

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function apiKey() {
  return required("CURSOR_API_KEY").trim().replace(/^['"]|['"]$/g, "");
}

function githubHeaders() {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${required("GITHUB_TOKEN")}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "bookbot-pr-review-hook",
  };
}

function cursorHeaders() {
  const key = apiKey();
  return {
    Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

function describeUnknown(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map(describeUnknown).filter(Boolean).join("; ");
  }
  if (typeof value === "object") {
    if (typeof value.message === "string" && value.message) {
      const code = typeof value.code === "string" ? value.code : "";
      return code && code !== "error" ? `${code}: ${value.message}` : value.message;
    }
    if (typeof value.error === "string" && value.error) return value.error;
    if (value.error && typeof value.error === "object") return describeUnknown(value.error);
    try {
      return JSON.stringify(value);
    } catch {
      return "unreadable error body";
    }
  }
  return String(value);
}

function formatApiError(status, body, statusText) {
  const detail = describeUnknown(body) || statusText || "request failed";
  return status ? `${status} ${detail}` : detail;
}

function describeFetchError(error) {
  const cause = error && error.cause;
  const detail =
    (cause && (cause.code || cause.message)) ||
    (error && error.message) ||
    String(error);
  return String(detail);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function fetchWithRetry(url, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const attempts = method === "GET" || method === "HEAD" ? FETCH_ATTEMPTS : 1;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fetch(url, options);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await sleep(attempt * 1000);
    }
  }
  throw new Error(`fetch failed: ${describeFetchError(lastError)}`);
}

async function github(path, options = {}) {
  const response = await fetchWithRetry(`https://api.github.com${path}`, {
    ...options,
    headers: { ...githubHeaders(), ...(options.headers || {}) },
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(
      `GitHub ${options.method || "GET"} ${path} failed: ${formatApiError(response.status, body, response.statusText)}`,
    );
  }
  return body;
}

async function cursor(path, options = {}) {
  const response = await fetchWithRetry(`${CURSOR_API}${path}`, {
    ...options,
    headers: { ...cursorHeaders(), ...(options.headers || {}) },
  });
  const body = await readJson(response);
  if (!response.ok) {
    const error = new Error(
      `Cursor ${options.method || "GET"} ${path} failed: ${formatApiError(response.status, body, response.statusText)}`,
    );
    error.status = response.status;
    error.body = body;
    error.code =
      (body && body.error && body.error.code) ||
      (body && body.code) ||
      null;
    throw error;
  }
  return body;
}

async function paginate(path) {
  const items = [];
  for (let page = 1; page <= 10; page += 1) {
    const join = path.includes("?") ? "&" : "?";
    const batch = await github(`${path}${join}per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

function collectText(pr, commits) {
  return [
    pr.title,
    pr.body,
    pr.head && pr.head.ref,
    ...commits.map((commit) => commit.commit && commit.commit.message),
  ]
    .filter(Boolean)
    .join("\n");
}

const AUTHORSHIP_RE =
  /(?:written|wrote|authored|generated|created|implemented)(?:\s+\w+){0,3}\s+(?:with|by|using)\s+((?:grok|composer|claude|gemini|muse|gpt)(?:[-\s][\w.]+)?)/gi;
const FAMILY_AUTHOR_RE =
  /\b(grok|composer|claude|gemini|muse|gpt)[- ]authored\b/gi;

function authorshipMentions(text) {
  const found = [];
  const source = String(text || "");
  AUTHORSHIP_RE.lastIndex = 0;
  for (const match of source.matchAll(AUTHORSHIP_RE)) found.push(match[1]);
  FAMILY_AUTHOR_RE.lastIndex = 0;
  for (const match of source.matchAll(FAMILY_AUTHOR_RE)) found.push(match[1]);
  return found;
}

function collectAuthorText(pr, commits) {
  const fromPullRequest = [
    pr && pr.title,
    pr && pr.body,
    pr && pr.head && pr.head.ref,
  ].flatMap((source) => authorshipMentions(source));
  if (fromPullRequest.length > 0) return fromPullRequest.join("\n");
  return (commits || [])
    .flatMap((commit) => authorshipMentions(commit.commit && commit.commit.message))
    .join("\n");
}

function secretValues() {
  const values = [];
  for (const name of ["CURSOR_API_KEY", "GITHUB_TOKEN", "GH_REVIEW_TOKEN"]) {
    const value = process.env[name];
    if (!value) continue;
    values.push(value);
    const stripped = value.trim().replace(/^['"]|['"]$/g, "");
    if (stripped && stripped !== value) values.push(stripped);
  }
  return [...new Set(values.filter(Boolean))];
}

function redactSecrets(text) {
  let output = String(text || "");
  for (const value of secretValues()) {
    output = output.split(value).join("[redacted]");
  }
  return output
    .replace(/(authorization:\s*(?:bearer|basic)\s+)\S+/gi, "$1[redacted]")
    .replace(/\b(?:bearer|basic)\s+[a-z0-9._~+/=-]{8,}/gi, "[redacted]");
}

function clipComment(text, limit = 60000) {
  const source = String(text || "");
  if (source.length <= limit) return source;
  return `${source.slice(0, limit)}\n\n[Review truncated at ${limit} characters.]`;
}

function modelFromAgentPayload(payload) {
  if (!payload || typeof payload !== "object") return [];
  const ids = [];
  const candidates = [
    payload.originalModelName,
    payload.modelName,
    payload.model && payload.model.id,
    payload.model && payload.model.modelId,
    payload.modelSelection && payload.modelSelection.modelId,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      ids.push(...extractModelIds(candidate));
      ids.push(candidate.trim().toLowerCase());
    }
  }
  if (ids.length === 0) {
    for (const [key, value] of Object.entries(payload)) {
      if (!/model/i.test(key)) continue;
      if (typeof value === "string") ids.push(...extractModelIds(value), value.trim().toLowerCase());
      else if (value && typeof value === "object") ids.push(...modelFromAgentPayload(value));
    }
  }
  return [...new Set(ids.filter(Boolean))];
}

async function lookupAgentModels(agentIds) {
  const modelIds = [];
  for (const agentId of agentIds) {
    try {
      const agent = await cursor(`/v1/agents/${agentId}`);
      const found = modelFromAgentPayload(agent);
      modelIds.push(...found);
      if (agent && agent.latestRunId) {
        const run = await cursor(`/v1/agents/${agentId}/runs/${agent.latestRunId}`);
        const runModels = modelFromAgentPayload(run);
        found.push(...runModels);
        modelIds.push(...runModels);
      }
      if (found.length === 0) {
        const keys = agent && typeof agent === "object" ? Object.keys(agent).join(",") : "";
        console.warn(`Author model missing from agent ${agentId}; keys: ${keys}`);
      }
    } catch (error) {
      console.warn(`Could not read author model for ${agentId}: ${error.message}`);
    }
  }
  return modelIds;
}

function modelIdsFromList(payload) {
  const items = (payload && (payload.items || payload.models || payload.data)) || [];
  const ids = [];
  for (const item of items) {
    if (!item) continue;
    if (typeof item === "string") {
      ids.push(item.toLowerCase());
      continue;
    }
    if (item.id) ids.push(String(item.id).toLowerCase());
    for (const alias of item.aliases || []) {
      if (alias) ids.push(String(alias).toLowerCase());
    }
  }
  return [...new Set(ids)];
}

async function listAvailableModels() {
  try {
    const payload = await cursor("/v1/models");
    const ids = modelIdsFromList(payload);
    return ids.length > 0 ? ids : null;
  } catch (error) {
    console.warn(`Could not list models: ${error.message}`);
    return null;
  }
}

function reviewPrompt({ pr, selection, baseRef, headRef }) {
  const author =
    selection.authorModelIds.length > 0
      ? selection.authorModelIds.join(", ")
      : selection.authorFamilies.length > 0
        ? selection.authorFamilies.join(", ")
        : "unknown (treat as human-written or unlabeled)";

  return [
    `Review pull request ${pr.html_url} and leave feedback on that pull request.`,
    "",
    " Independence rule:",
    `- The change was written with: ${author}.`,
    `- You are reviewing with: ${selection.reviewer.id}.`,
    "- Stay independent. Judge the code on its merits. Do not assume the author's approach is correct.",
    "",
    "Scope:",
    `- Base branch: ${baseRef}`,
    `- Head branch: ${headRef}`,
    "- Read the diff and the surrounding code it touches.",
    "- Report obvious logic flaws and syntax errors.",
    "- Name the file and line. Say what the code does and what is wrong.",
    "- Skip style nits, missing tests, and speculative redesigns.",
    "",
    "Hard limits:",
    "- Do not edit files, commit, push, or open another pull request.",
    "- Do not approve or merge.",
    "- Post one GitHub pull request review comment with your findings.",
    "- Use COMMENT, never APPROVE or REQUEST_CHANGES, unless a finding is a clear defect.",
    "- If you request changes, keep the tone specific and actionable.",
    "- Start the comment with: Independent review by " + selection.reviewer.id + ".",
    "- If you find no obvious logic flaw or syntax error, say that in a short comment.",
  ].join("\n");
}

function reviewedShaMarker(sha) {
  return `<!-- reviewed-sha: ${sha} -->`;
}

function reviewStartedShaMarker(sha) {
  return `<!-- review-started-sha: ${sha} -->`;
}

function commentHasReviewedSha(body, sha) {
  return Boolean(
    body &&
      sha &&
      body.includes(COMMENT_MARKER) &&
      body.includes(reviewedShaMarker(sha)),
  );
}

function commentHasRecentReviewStart(comment, sha, now = Date.now()) {
  if (!comment || !comment.body || !sha) return false;
  if (!comment.body.includes(COMMENT_MARKER)) return false;
  if (!comment.body.includes(reviewStartedShaMarker(sha))) return false;
  const updated = Date.parse(comment.updated_at || comment.created_at || "");
  if (!Number.isFinite(updated)) return false;
  return now - updated < 60 * 60 * 1000;
}

async function currentCommentLogin() {
  try {
    const me = await github("/user");
    if (me && me.login) return me.login;
  } catch (error) {
    console.warn(`Could not read the review token user: ${error.message}`);
  }
  return "github-actions[bot]";
}

function reviewHasFindings(comments, sha, authors) {
  const started = comments.find(
    (comment) =>
      isTrustedHookComment(comment, authors) &&
      comment.body.includes(reviewStartedShaMarker(sha)),
  );
  if (!started) return false;
  const startedAt = Date.parse(started.created_at || started.updated_at || "");
  return comments.some((comment) => {
    if (!comment || !comment.body || !comment.body.includes("Independent review by")) return false;
    const created = Date.parse(comment.created_at || "");
    return Number.isFinite(startedAt) && Number.isFinite(created) && created >= startedAt;
  });
}

function isTrustedHookComment(comment, authors) {
  return Boolean(
    comment &&
      comment.body &&
      comment.body.includes(COMMENT_MARKER) &&
      comment.user &&
      authors.has(comment.user.login),
  );
}

function reviewSkipReason(pr, repo) {
  const owner = String(repo || "").split("/")[0];
  if (!pr || pr.state !== "open") return "Skipping a pull request that is not open.";
  if (pr.draft) return "Skipping a draft pull request until it is marked ready.";
  if (owner !== PERSONAL_OWNER) return "Skipping a repository outside the personal account.";
  if (!pr.user || pr.user.login !== owner) return "Skipping a pull request opened by someone else.";
  if (pr.head && pr.head.repo && pr.head.repo.full_name !== repo) {
    return "Skipping fork pull request.";
  }
  return "";
}

async function upsertComment(repo, issueNumber, body, sha, startedSha) {
  const comments = await paginate(`/repos/${repo}/issues/${issueNumber}/comments`);
  const login = await currentCommentLogin();
  const existing = comments.find((comment) => isTrustedHookComment(comment, new Set([login])));
  const markers = [COMMENT_MARKER];
  if (sha) markers.push(reviewedShaMarker(sha));
  if (startedSha) markers.push(reviewStartedShaMarker(startedSha));
  const payload = { body: clipComment(redactSecrets(`${markers.join("\n")}\n${body}`)) };
  if (existing) {
    await github(`/repos/${repo}/issues/comments/${existing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return existing.id;
  }
  const created = await github(`/repos/${repo}/issues/${issueNumber}/comments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return created.id;
}

async function githubDiff(repo, prNumber) {
  const response = await fetchWithRetry(`https://api.github.com/repos/${repo}/pulls/${prNumber}`, {
    headers: {
      ...githubHeaders(),
      Accept: "application/vnd.github.diff",
    },
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`GitHub GET pull request diff failed: ${response.status} ${text.slice(0, 300)}`);
  }
  return text;
}

function clipDiff(diff, limit = 80000) {
  if (!diff) return "(The pull request diff was empty.)";
  if (diff.length <= limit) return diff;
  return `${diff.slice(0, limit)}\n\n[Diff truncated at ${limit} characters.]`;
}

async function runLocalReview({ selection, prompt, cwd }) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-review-"));
  const promptFile = path.join(workDir, "prompt.txt");
  const outputFile = path.join(workDir, "review.txt");
  fs.writeFileSync(promptFile, prompt);

  const child = spawnSync(process.execPath, [path.join(__dirname, "local-review.js")], {
    cwd,
    encoding: "utf8",
    timeout: 20 * 60 * 1000,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      CURSOR_API_KEY: apiKey(),
      REVIEW_PROMPT_FILE: promptFile,
      REVIEW_OUT: outputFile,
      REVIEW_MODEL: selection.reviewer.id,
      GITHUB_WORKSPACE: cwd,
    },
  });

  const childOutput = [child.stdout, child.stderr].filter(Boolean).join("\n").trim();
  if (childOutput) console.error(redactSecrets(childOutput));
  if (child.error) {
    throw new Error(`Runner review failed: ${child.error.message}`);
  }
  if (child.signal) {
    throw new Error(
      childOutput
        ? `Runner review crashed with ${child.signal}: ${childOutput}`
        : `Runner review crashed with ${child.signal} and printed no output.`,
    );
  }
  if (child.status !== 0) {
    const detail = childOutput || `exit ${child.status}`;
    throw new Error(`Runner review failed: ${detail}`);
  }

  const text = fs.readFileSync(outputFile, "utf8").trim();
  if (!text) {
    throw new Error("Runner review finished without any review text.");
  }
  return redactSecrets(text);
}

async function launchReviewer({ pr, repoUrl, selection, prompt }) {
  return cursor("/v1/agents", {
    method: "POST",
    body: JSON.stringify({
      name: `PR review #${pr.number} (${selection.reviewer.id})`.slice(0, 100),
      prompt: { text: prompt },
      model: { id: selection.reviewer.id },
      repos: [{ url: repoUrl, prUrl: pr.html_url }],
      autoCreatePR: false,
      workOnCurrentBranch: false,
    }),
  });
}

function isInvalidModelError(error) {
  const code = String(error && error.code ? error.code : "").toLowerCase();
  const message = String(error && error.message ? error.message : "").toLowerCase();
  return (
    code === "invalid_model" ||
    message.includes("invalid_model") ||
    /invalid model|unknown model|model .* not (found|available|supported)/.test(message)
  );
}

function isUsageLimitError(error) {
  const code = String(error && error.code ? error.code : "").toLowerCase();
  const message = String(error && error.message ? error.message : "").toLowerCase();
  return (
    code === "usage_limit_exceeded" ||
    message.includes("usage_limit_exceeded") ||
    message.includes("prepaid balance")
  );
}

function isAuthError(error) {
  const code = String(error && error.code ? error.code : "").toLowerCase();
  const message = String(error && error.message ? error.message : "").toLowerCase();
  return (
    (error && error.status === 401) ||
    message.includes("invalid user api key") ||
    code === "unauthorized" ||
    code === "api_key_not_found" ||
    code === "invalid_api_key"
  );
}

function canReviewOnRunner(error) {
  return Boolean(error) && !isAuthError(error);
}

function setupHint(error) {
  const code = String(error && error.code ? error.code : "").toLowerCase();
  const message = String(error && error.message ? error.message : "").toLowerCase();
  if (
    (error && error.status === 401) ||
    message.includes("invalid user api key") ||
    code === "unauthorized" ||
    code === "api_key_not_found"
  ) {
    return "Create a **Grok Build** key in the dashboard under API Keys, not a Grok API key, then update the `CURSOR_API_KEY` secret.";
  }
  if (isUsageLimitError(error)) {
    return "Cloud Agent launch through the API is checking prepaid credit instead of included Grok usage. The hook will try a read-only Cursor CLI review on the GitHub runner when that happens.";
  }
  if (code === "integration_not_connected" || code === "repository_access") {
    return "Connect this GitHub repository to Grok Build so the review agent can open the pull request.";
  }
  if (code === "plan_required" || code === "feature_unavailable") {
    return "This Grok Build account needs Cloud Agent access before the review hook can launch a reviewer.";
  }
  return "";
}

async function main() {
  const repo = required("GITHUB_REPOSITORY");
  const prNumber = Number(required("PR_NUMBER"));
  const repoUrl = process.env.REPO_URL || `https://github.com/${repo}`;

  if (!process.env.CURSOR_API_KEY) {
    const message = [
      "## Independent PR review skipped",
      "",
      "This review needs a `CURSOR_API_KEY` Actions secret on `faine1996/bookbot`.",
      "Create a **Grok Build** key in the dashboard under API Keys, then add it at",
      "https://github.com/faine1996/bookbot/settings/secrets/actions.",
      "",
      "After the secret is in place, re-run the **PR review** workflow or push a new commit.",
    ].join("\n");
    await upsertComment(repo, prNumber, message);
    throw new Error("CURSOR_API_KEY is not set");
  }

  const pr = await github(`/repos/${repo}/pulls/${prNumber}`);
  const skip = reviewSkipReason(pr, repo);
  if (skip) {
    console.log(skip);
    return;
  }
  const headSha = pr.head && pr.head.sha;

  const commits = await paginate(`/repos/${repo}/pulls/${prNumber}/commits`);
  const text = collectText(pr, commits);
  const authorText = collectAuthorText(pr, commits);
  const agentIds = extractAgentIds(text);
  const lookedUp = await lookupAgentModels(agentIds);
  const authorModelIds = [...extractModelIds(authorText), ...lookedUp].filter(
    (id) => isVersionedModelId(id) || familyOf(id) !== "unknown",
  );
  const authorFamilies = [
    ...extractFamilies(authorText),
    ...authorModelIds.map(familyOf),
  ];
  console.log(
    JSON.stringify({
      agentIds,
      authorModelIds,
      authorFamilies,
    }),
  );
  const availableModelIds = await listAvailableModels();
  const rejectedModelIds = [];

  let launched;
  let selection;
  let lastError;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      selection = selectReviewerModel({
        authorModelIds,
        authorFamilies,
        availableModelIds: availableModelIds || undefined,
        excludeModelIds: rejectedModelIds,
      });
      const prompt = reviewPrompt({
        pr,
        selection,
        baseRef: pr.base.ref,
        headRef: pr.head.ref,
      });
      try {
        launched = await launchReviewer({ pr, repoUrl, selection, prompt });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (!isInvalidModelError(error)) break;
        rejectedModelIds.push(selection.reviewer.id);
        console.warn(`Reviewer model ${selection.reviewer.id} was rejected: ${error.message}`);
      }
    }
  } catch (error) {
    lastError = error;
  }

  if (!launched && selection && canReviewOnRunner(lastError)) {
    console.error(`Cloud Agent launch failed: ${lastError.message}`);
    let runnerError;
    try {
      if (rejectedModelIds.some((id) => id === selection.reviewer.id)) {
        selection = selectReviewerModel({
          authorModelIds,
          authorFamilies,
          availableModelIds: availableModelIds || undefined,
          excludeModelIds: rejectedModelIds,
        });
      }
      const diff = await githubDiff(repo, prNumber);
      const localPrompt = [
        reviewPrompt({
          pr,
          selection,
          baseRef: pr.base.ref,
          headRef: pr.head.ref,
        }),
        "",
        "The Cloud Agents API could not start a review agent, so you are reviewing on the GitHub Actions runner.",
        "Stay in ask mode. Read the repository. Do not edit files.",
        "Return the pull request review comment as your final answer.",
        "",
        "Pull request diff:",
        clipDiff(diff),
      ].join("\n");
      const reviewText = await runLocalReview({
        selection,
        prompt: localPrompt,
        cwd: process.env.REVIEW_WORKSPACE || process.env.GITHUB_WORKSPACE || process.cwd(),
      });
      const authorLabel =
        selection.authorModelIds.join(", ") ||
        selection.authorFamilies.join(", ") ||
        "unknown";
      await upsertComment(
        repo,
        prNumber,
        [
          "## Independent PR review",
          "",
          `- Author model: \`${authorLabel}\``,
          `- Reviewer model: \`${selection.reviewer.id}\``,
          `- Why this reviewer: ${selection.reason}`,
          `- Cloud Agent launch failed (${lastError && lastError.code ? lastError.code : "launch error"}), so this review ran with the Cursor CLI on the GitHub runner.`,
          "",
          reviewText,
        ].join("\n"),
        headSha,
      );
      console.log(
        JSON.stringify(
          {
            pr: prNumber,
            authorModelIds: selection.authorModelIds,
            reviewer: selection.reviewer.id,
            mode: "local-fallback",
          },
          null,
          2,
        ),
      );
      return;
    } catch (error) {
      runnerError = error;
      console.error(`Runner review failed: ${redactSecrets(error.message || error)}`);
    }
    if (runnerError) lastError = runnerError;
  }

  if (!launched) {
    const hint = setupHint(lastError);
    await upsertComment(
      repo,
      prNumber,
      [
        "## Independent PR review failed",
        "",
        lastError ? lastError.message : "The review agent could not be launched.",
        hint ? "" : null,
        hint || null,
      ]
        .filter((line) => line !== null)
        .join("\n"),
    );
    throw lastError || new Error("The review agent could not be launched.");
  }

  const agent = launched.agent || launched;
  const agentUrl = agent.url || (agent.id ? `https://cursor.com/agents/${agent.id}` : "");

  const authorLabel =
    selection.authorModelIds.join(", ") ||
    selection.authorFamilies.join(", ") ||
    "unknown";

  await upsertComment(
    repo,
    prNumber,
    [
      "## Independent PR review started",
      "",
      `- Author model: \`${authorLabel}\``,
      `- Reviewer model: \`${selection.reviewer.id}\``,
      `- Why this reviewer: ${selection.reason}`,
      agentUrl ? `- Review run: ${agentUrl}` : "",
      "",
      "The reviewer will post findings on this pull request. It uses a different model from the one that wrote the change.",
    ]
      .filter(Boolean)
      .join("\n"),
    null,
    headSha,
  );

  console.log(
    JSON.stringify(
      {
        pr: prNumber,
        authorModelIds: selection.authorModelIds,
        reviewer: selection.reviewer.id,
        agentId: agent.id || null,
        agentUrl,
      },
      null,
      2,
    ),
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(redactSecrets(error.message || error));
    process.exit(1);
  });
}

module.exports = {
  describeUnknown,
  formatApiError,
  modelIdsFromList,
  isInvalidModelError,
  isUsageLimitError,
  setupHint,
  clipDiff,
  clipComment,
  collectAuthorText,
  redactSecrets,
  canReviewOnRunner,
  reviewSkipReason,
  commentHasReviewedSha,
  commentHasRecentReviewStart,
  reviewHasFindings,
  isTrustedHookComment,
  reviewedShaMarker,
  reviewStartedShaMarker,
  COMMENT_MARKER,
};
