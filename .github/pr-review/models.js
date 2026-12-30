"use strict";

/**
 * Reviewer pool. Each entry is a different model family so a review
 * can stay independent of the model that wrote the change.
 *
 * Prefer a strong reviewer first. The selector skips any family that
 * authored the pull request.
 */
const REVIEWER_POOL = [
  { id: "claude-opus-5-6", family: "claude" },
  { id: "gpt-6.3-astra", family: "openai" },
  { id: "gemini-4-neon", family: "gemini" },
  { id: "grok-4.7", family: "grok" },
  { id: "muse-wonder-1.0", family: "muse" },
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
 * Pick a reviewer model that did not write the change.
 *
 * @param {object} input
 * @param {string[]} [input.authorModelIds]
 * @param {string[]} [input.authorFamilies]
 * @param {string[]} [input.availableModelIds] IDs returned by GET /v1/models
 */
function selectReviewerModel(input = {}) {
  const authorModelIds = unique((input.authorModelIds || []).map((id) => String(id).toLowerCase()));
  const authorFamilies = unique([
    ...(input.authorFamilies || []),
    ...authorModelIds.map(familyOf),
  ]).filter((family) => family && family !== "unknown");

  const available = input.availableModelIds
    ? new Set(input.availableModelIds.map((id) => String(id).toLowerCase()))
    : null;

  const pool = REVIEWER_POOL.filter((candidate) => {
    if (available && !available.has(candidate.id)) return false;
    if (authorModelIds.includes(candidate.id)) return false;
    return true;
  });

  const differentFamily = pool.find((candidate) => !authorFamilies.includes(candidate.family));
  if (differentFamily) {
    return {
      reviewer: differentFamily,
      authorModelIds,
      authorFamilies,
      reason: authorFamilies.length
        ? `Author family ${authorFamilies.join(", ")}; reviewing with ${differentFamily.id}`
        : `Author model unknown; reviewing with ${differentFamily.id}`,
    };
  }

  const differentModel = pool[0];
  if (differentModel) {
    return {
      reviewer: differentModel,
      authorModelIds,
      authorFamilies,
      reason: `No unused family left; reviewing with different model ${differentModel.id}`,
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
