"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  describeUnknown,
  formatApiError,
  modelIdsFromList,
  isInvalidModelError,
  isUsageLimitError,
  setupHint,
  clipDiff,
} = require("./review");

describe("formatApiError", () => {
  it("reads the nested Cloud Agents error object", () => {
    const body = {
      error: {
        code: "invalid_model",
        message: "Model grok-4.6 is not available",
      },
    };
    assert.equal(
      formatApiError(400, body, "Bad Request"),
      "400 invalid_model: Model grok-4.6 is not available",
    );
  });

  it("keeps a plain invalid-key message", () => {
    assert.equal(
      formatApiError(401, { code: "error", message: "Invalid User API Key" }, "Unauthorized"),
      "401 Invalid User API Key",
    );
  });

  it("does not collapse an object into [object Object]", () => {
    assert.notEqual(describeUnknown({ error: { code: "plan_required" } }), "[object Object]");
  });
});

describe("modelIdsFromList", () => {
  it("collects model ids and aliases", () => {
    assert.deepEqual(
      modelIdsFromList({
        items: [
          { id: "grok-4.6", aliases: ["grok-4.6-high"] },
          { id: "composer-2.5" },
        ],
      }),
      ["grok-4.6", "grok-4.6-high", "composer-2.5"],
    );
  });
});

describe("launch errors", () => {
  it("detects an invalid reviewer model", () => {
    const error = new Error("Cursor POST /v1/agents failed: 400 invalid_model: nope");
    error.code = "invalid_model";
    assert.equal(isInvalidModelError(error), true);
  });

  it("explains a Grok API key used by mistake", () => {
    const error = new Error("Cursor POST /v1/agents failed: 401 Invalid User API Key");
    assert.match(setupHint(error), /Grok Build/);
  });

  it("detects the prepaid-balance launch refusal", () => {
    const error = new Error(
      "Cursor POST /v1/agents failed: 400 usage_limit_exceeded: Your prepaid balance is used up.",
    );
    error.code = "usage_limit_exceeded";
    assert.equal(isUsageLimitError(error), true);
  });
});

describe("clipDiff", () => {
  it("keeps a short diff and marks a truncated one", () => {
    assert.equal(clipDiff("abc", 10), "abc");
    assert.match(clipDiff("abcdefghijk", 4), /Diff truncated/);
  });
});
