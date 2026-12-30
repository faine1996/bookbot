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
  clipComment,
  collectAuthorText,
  redactSecrets,
  canReviewOnRunner,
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

describe("collectAuthorText", () => {
  it("ignores reviewer model names that only describe the hook", () => {
    const text = collectAuthorText(
      {
        title: "Add a pull request review hook",
        body: "Code written with Grok 4.7 is reviewed by Grok 4.6. Fallback is Composer 2.5.",
        head: { ref: "cursor/pr-review-hook" },
      },
      [],
    );
    assert.match(text, /Grok 4.7/);
    assert.doesNotMatch(text, /Composer 2.5/);
  });

  it("prefers the pull request author over a later commit that names another model", () => {
    const text = collectAuthorText(
      {
        title: "Add a pull request review hook",
        body: "Code written with Grok 4.7 is reviewed by Grok 4.6.",
        head: { ref: "cursor/pr-review-hook" },
      },
      [
        {
          commit: {
            message:
              "Detect Wrote this with as the author model\nA pull request that says it was written with Grok 4.6 was reviewed by Grok 4.6.",
          },
        },
      ],
    );
    assert.match(text, /Grok 4\.7/);
    assert.doesNotMatch(text, /Grok 4\.6/);
  });

  it("reads Wrote this with as the author model", () => {
    const text = collectAuthorText(
      {
        title: "Add login",
        body: "Wrote this with grok-4.6.",
        head: { ref: "login" },
      },
      [],
    );
    assert.match(text, /grok-4\.6/);
  });

  it("does not treat reviewer names in commit messages as the author", () => {
    const text = collectAuthorText(
      {
        title: "Add a pull request review hook that uses an older Grok model",
        body: "Code written with Grok 4.7 is reviewed by Grok 4.6. Fallback is Composer 2.5.",
        head: { ref: "cursor/pr-review-hook-dc91" },
      },
      [
        {
          commit: {
            message:
              "Review pull requests with an older Grok model\nCode written with Grok 4.7 is reviewed by Grok 4.6, with Grok 4.5 and Composer 2.5 as fallbacks",
          },
        },
        {
          commit: {
            message: "Keep the reviewer off the author model\nGrok 4.6 reviewed a Grok-authored change.",
          },
        },
      ],
    );
    assert.match(text, /Grok 4.7/);
    assert.match(text, /Grok/);
    assert.doesNotMatch(text, /Grok 4.6/);
    assert.doesNotMatch(text, /Grok 4.5/);
    assert.doesNotMatch(text, /Composer 2.5/);
  });
});

describe("redactSecrets", () => {
  it("removes the review key from posted text", () => {
    const previous = process.env.CURSOR_API_KEY;
    process.env.CURSOR_API_KEY = "cursor-secret-value";
    try {
      assert.equal(redactSecrets("key cursor-secret-value leaked"), "key [redacted] leaked");
    } finally {
      if (previous == null) delete process.env.CURSOR_API_KEY;
      else process.env.CURSOR_API_KEY = previous;
    }
  });

  it("removes a quoted key after the hook strips the quotes", () => {
    const previous = process.env.CURSOR_API_KEY;
    process.env.CURSOR_API_KEY = '"cursor-secret-value"';
    try {
      assert.equal(redactSecrets("key cursor-secret-value leaked"), "key [redacted] leaked");
    } finally {
      if (previous == null) delete process.env.CURSOR_API_KEY;
      else process.env.CURSOR_API_KEY = previous;
    }
  });
});

describe("clipComment", () => {
  it("keeps a short comment and marks a truncated one", () => {
    assert.equal(clipComment("abc", 10), "abc");
    assert.match(clipComment("abcdefghijk", 4), /Review truncated/);
  });
});

describe("canReviewOnRunner", () => {
  it("falls back when Cloud Agent launch is refused", () => {
    const error = new Error("Cursor POST /v1/agents failed: 403 integration_not_connected");
    error.code = "integration_not_connected";
    assert.equal(canReviewOnRunner(error), true);
  });

  it("does not fall back when the API key is rejected", () => {
    const error = new Error("Cursor POST /v1/agents failed: 401 unauthorized");
    error.code = "unauthorized";
    assert.equal(canReviewOnRunner(error), false);
  });

  it("does not fall back on HTTP 401 even when the body is generic", () => {
    const error = new Error("Cursor POST /v1/agents failed: 401 request failed");
    error.status = 401;
    assert.equal(canReviewOnRunner(error), false);
  });
});

describe("review prompt scope", () => {
  it("asks for logic flaws and syntax errors", () => {
    const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "review.js"), "utf8");
    assert.match(source, /obvious logic flaws and syntax errors/);
    assert.doesNotMatch(source, /appointment or calendar/);
  });
});

describe("clipDiff", () => {
  it("keeps a short diff and marks a truncated one", () => {
    assert.equal(clipDiff("abc", 10), "abc");
    assert.match(clipDiff("abcdefghijk", 4), /Diff truncated/);
  });
});
