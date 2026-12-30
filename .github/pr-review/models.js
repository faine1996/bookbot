"use strict";

/**
 * First-party reviewer pool. Older Grok models come first so a review
 * stays on the included Grok plan and still uses a different model
 * from the one that wrote the change.
 */
const REVIEWER_POOL = [
  { id: "grok-4.6", family: "grok" },
  { id: "grok-4.5", family: "grok" },
  { id: "composer-2.5", family: "composer" },
  { id: "grok-4.7", family: "grok" },
];

const MODEL_PATTERNS = [
  { family: "claude", re: /\b(claude(?:-[\w.]+)?|opus-5(?:\.\d)?|sonnet-5(?:\.\d)?|fable-5(?:\.\d)?)\b/gi },
  { family: "openai", re: /\b(gpt-[\w.]+|gpt-6(?:\.\d)?(?:-\w+)?|o[1-9](?:-[\w.]+)?)\b/gi },
  { family: "gemini", re: /\b(gemini(?:-[\w.]+)?)\b/gi },
  { family: "grok", re: /\b(grok(?:-[\w.]+)?)\b/gi },
  { family: "composer", re: /\b(composer(?:-[\w.]+)?)\b/gi },
  { family: "muse", re: /\b(muse(?:-[\w.]+)?)\b/gi },
];

const MODEL_ID_RE =
  /\b(?:claude|gpt|gemini|grok|composer|muse)(?:-[\w.]+)+\b/gi;

function familyOf(modelId) {
  const id = String(modelId || "").toLowerCase();
  if (!id) return "unknown";
  if (id.includes("claude") || id.includes("opus") || id.includes("sonnet") || id.includes("fable")) {
    return "claude";
  }
  if (id.includes("gpt") || id.startsWith("o1") || id.startsWith("o3") || id.startsWith("o4")) {
    return "openai";
  }
  if (id.includes("gemini")) return "gemini";
  if (id.includes("composer")) return "composer";
  if (id.includes("grok")) return "grok";
  if (id.includes("muse")) return "muse";
  return "unknown";
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function extractModelIds(text) {
  if (!text) return [];
  return unique(String(text).match(MODEL_ID_RE) || []).map((id) => id.toLowerCase());
}

function extractFamilies(text) {
  if (!text) return [];
  const families = [];
  for (const { family, re } of MODEL_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) families.push(family);
  }
  return unique(families);
}

function extractAgentIds(text) {
  if (!text) return [];
  const matches = String(text).match(/\bbc-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi);
  return unique(matches || []).map((id) => id.toLowerCase());
}

/**
 * Pick a first-party reviewer model that did not write the change.
 *
 * @param {object} input
 * @param {string[]} [input.authorModelIds]
 * @param {string[]} [input.authorFamilies]
 * @param {string[]} [input.availableModelIds] IDs returned by GET /v1/models
 * @param {string[]} [input.excludeModelIds] Reviewer IDs already rejected by the API
 */
function selectReviewerModel(input = {}) {
  const authorModelIds = unique((input.authorModelIds || []).map((id) => String(id).toLowerCase()));
  const authorFamilies = unique([
    ...(input.authorFamilies || []),
    ...authorModelIds.map(familyOf),
  ]).filter((family) => family && family !== "unknown");

  const availableIds = (input.availableModelIds || [])
    .map((id) => String(id).toLowerCase())
    .filter(Boolean);
  const available = availableIds.length > 0 ? new Set(availableIds) : null;
  const excluded = new Set(
    (input.excludeModelIds || []).map((id) => String(id).toLowerCase()),
  );

  const pool = REVIEWER_POOL.filter((candidate) => {
    if (available && !available.has(candidate.id)) return false;
    if (authorModelIds.includes(candidate.id)) return false;
    if (excluded.has(candidate.id)) return false;
    return true;
  });

  const reviewer = pool[0];
  if (reviewer) {
    const authorLabel = authorModelIds.join(", ") || authorFamilies.join(", ");
    return {
      reviewer,
      authorModelIds,
      authorFamilies,
      reason: authorLabel
        ? `Author model ${authorLabel}; reviewing with ${reviewer.id}`
        : `Author model unknown; reviewing with ${reviewer.id}`,
    };
  }

  throw new Error(
    "No reviewer model is available that differs from the model that wrote this pull request.",
  );
}

module.exports = {
  REVIEWER_POOL,
  familyOf,
  extractModelIds,
  extractFamilies,
  extractAgentIds,
  selectReviewerModel,
};
