"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  commentHasRecentReviewStart,
  commentHasReviewedSha,
  reviewHasFindings,
  isTrustedHookComment,
  redactSecrets,
  reviewSkipReason,
} = require("./review");

const PERSONAL_OWNER = "faine1996";
const MAX_REVIEWS_PER_RUN = 2;

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function reviewToken() {
  return required("GH_REVIEW_TOKEN").trim().replace(/^['"]|['"]$/g, "");
}

function headers() {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${reviewToken()}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "personal-pr-review",
  };
}

async function github(pathname) {
  const response = await fetch(`https://api.github.com${pathname}`, { headers: headers() });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  if (!response.ok) {
    const detail = body && (body.message || body.raw) ? body.message || body.raw : response.statusText;
    throw new Error(`GitHub GET ${pathname} failed: ${response.status} ${detail}`);
  }
  return body;
}

async function paginate(pathname) {
  const items = [];
  for (let page = 1; page <= 10; page += 1) {
    const join = pathname.includes("?") ? "&" : "?";
    const batch = await github(`${pathname}${join}per_page=100&page=${page}`);
    if (!Array.isArray(batch) || batch.length === 0) break;
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

function isPersonalRepo(repo) {
  return Boolean(
    repo &&
      repo.owner &&
      repo.owner.login === PERSONAL_OWNER &&
      repo.fork === false &&
      repo.archived === false,
  );
}

function checkoutPullRequest(repo, prNumber, destination) {
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const token = reviewToken();
  const remote = `https://x-access-token:${encodeURIComponent(token)}@github.com/${repo}.git`;
  const run = (args) => {
    const result = spawnSync("git", args, {
      cwd: destination,
      encoding: "utf8",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    if (result.status !== 0) {
      const detail = redactSecrets(`${result.stderr || ""} ${result.stdout || ""}`.trim());
      throw new Error(`git ${args[0]} failed for ${repo}#${prNumber}: ${detail}`);
    }
  };
  run(["init"]);
  run(["remote", "add", "origin", remote]);
  run(["fetch", "--depth", "1", "origin", `pull/${prNumber}/head`]);
  run(["checkout", "--detach", "FETCH_HEAD"]);
  run(["remote", "set-url", "origin", `https://github.com/${repo}.git`]);
}

async function trustedAuthors() {
  const authors = new Set(["github-actions[bot]", PERSONAL_OWNER]);
  const me = await github("/user");
  if (me && me.login) authors.add(me.login);
  return authors;
}

async function alreadyReviewed(repo, prNumber, sha, authors) {
  const comments = await paginate(`/repos/${repo}/issues/${prNumber}/comments`);
  if (reviewHasFindings(comments, sha, authors)) return true;
  return comments.some((comment) => {
    if (!isTrustedHookComment(comment, authors)) return false;
    return commentHasReviewedSha(comment.body, sha) || commentHasRecentReviewStart(comment, sha);
  });
}

async function collectCandidates() {
  const authors = await trustedAuthors();
  const repos = (await paginate("/user/repos?affiliation=owner&sort=full_name")).filter(isPersonalRepo);
  const candidates = [];
  for (const repo of repos) {
    try {
      const pulls = await paginate(`/repos/${repo.full_name}/pulls?state=open`);
      for (const summary of pulls) {
        const pr = await github(`/repos/${repo.full_name}/pulls/${summary.number}`);
        const skip = reviewSkipReason(pr, repo.full_name);
        if (skip) continue;
        const sha = pr.head && pr.head.sha;
        if (!sha) continue;
        if (await alreadyReviewed(repo.full_name, pr.number, sha, authors)) continue;
        candidates.push({
          repo: repo.full_name,
          number: pr.number,
          sha,
          updatedAt: pr.updated_at || "",
        });
      }
    } catch (error) {
      console.error(
        `Could not scan ${repo.full_name}: ${redactSecrets(error.message || error)}`,
      );
    }
  }
  candidates.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  return candidates;
}

function runReview(candidate, workspace) {
  const result = spawnSync(process.execPath, [path.join(__dirname, "review.js")], {
    cwd: path.join(__dirname, "..", ".."),
    encoding: "utf8",
    timeout: 25 * 60 * 1000,
    env: {
      ...process.env,
      GITHUB_TOKEN: reviewToken(),
      GITHUB_REPOSITORY: candidate.repo,
      PR_NUMBER: String(candidate.number),
      REPO_URL: `https://github.com/${candidate.repo}`,
      REVIEW_WORKSPACE: workspace,
    },
  });
  const output = redactSecrets([result.stdout, result.stderr].filter(Boolean).join("\n").trim());
  if (output) console.log(output);
  if (result.status !== 0) {
    throw new Error(`Review failed for ${candidate.repo}#${candidate.number}`);
  }
}

async function main() {
  if (!process.env.CURSOR_API_KEY) {
    throw new Error("CURSOR_API_KEY is required on faine1996/bookbot");
  }
  const candidates = await collectCandidates();
  console.log(
    JSON.stringify({
      waiting: candidates.length,
      reviewingUpTo: MAX_REVIEWS_PER_RUN,
    }),
  );
  const failures = [];
  let reviewed = 0;
  for (const candidate of candidates) {
    if (reviewed >= MAX_REVIEWS_PER_RUN) break;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "personal-pr-"));
    try {
      checkoutPullRequest(candidate.repo, candidate.number, workspace);
      runReview(candidate, workspace);
      reviewed += 1;
    } catch (error) {
      failures.push(`${candidate.repo}#${candidate.number}: ${redactSecrets(error.message || error)}`);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  }
  if (failures.length > 0) {
    throw new Error(failures.join("\n"));
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(redactSecrets(error.message || error));
    process.exit(1);
  });
}

module.exports = {
  isPersonalRepo,
  PERSONAL_OWNER,
};
