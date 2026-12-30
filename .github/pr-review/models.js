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

const SPACED_MODEL_RE =
  /\b(grok|composer|claude|gemini|muse|gpt)\s+(\d+(?:\.\d+)?)\b/gi;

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

function modelIsAvailable(candidateId, availableIds) {
  return availableIds.some((id) => sameModel(id, candidateId));
}

function sameModel(modelId, candidateId) {
  const id = String(modelId || "").toLowerCase();
  const candidate = String(candidateId || "").toLowerCase();
  return id === candidate || id.startsWith(`${candidate}-`) || id.startsWith(`${candidate}[`);
}

function isVersionedModelId(modelId) {
  const id = String(modelId || "").toLowerCase();
  return Boolean(id) && /\d/.test(id) && familyOf(id) !== "unknown";
}

function extractModelIds(text) {
  if (!text) return [];
  const source = String(text);
  const ids = (source.match(MODEL_ID_RE) || [])
    .map((id) => id.toLowerCase())
    .filter(isVersionedModelId);
  SPACED_MODEL_RE.lastIndex = 0;
  for (const match of source.matchAll(SPACED_MODEL_RE)) {
    ids.push(`${match[1].toLowerCase()}-${match[2]}`);
  }
  return unique(ids);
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
  const rawAuthorIds = unique((input.authorModelIds || []).map((id) => String(id).toLowerCase()));
  const authorModelIds = rawAuthorIds.filter(isVersionedModelId);
  const authorFamilies = unique([
    ...(input.authorFamilies || []),
    ...rawAuthorIds.map(familyOf),
    ...authorModelIds.map(familyOf),
  ]).filter((family) => family && family !== "unknown");

  const availableIds = (input.availableModelIds || [])
    .map((id) => String(id).toLowerCase())
    .filter(Boolean);
  const available = availableIds.length > 0 ? availableIds : null;
  const excluded = new Set(
    (input.excludeModelIds || []).map((id) => String(id).toLowerCase()),
  );
  const familiesWithKnownIds = new Set(authorModelIds.map(familyOf));

  const pool = REVIEWER_POOL.filter((candidate) => {
    if (available && !modelIsAvailable(candidate.id, available)) return false;
    if (authorModelIds.some((id) => sameModel(id, candidate.id))) return false;
    if (
      authorFamilies.includes(candidate.family) &&
      !familiesWithKnownIds.has(candidate.family)
    ) {
      return false;
    }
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
  isVersionedModelId,
  selectReviewerModel,
};
