"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  familyOf,
  extractModelIds,
  extractFamilies,
  extractAgentIds,
  selectReviewerModel,
} = require("./models");

describe("familyOf", () => {
  it("maps known model ids to families", () => {
    assert.equal(familyOf("grok-4.7"), "grok");
    assert.equal(familyOf("claude-opus-5-6"), "claude");
    assert.equal(familyOf("gpt-6.3-astra"), "openai");
    assert.equal(familyOf("composer-2.5"), "composer");
    assert.equal(familyOf("gemini-4-neon"), "gemini");
  });
});

describe("extractors", () => {
  it("reads model ids and families from pull request text", () => {
    const text = "Wrote this with grok-4.7 after trying Claude Opus.";
    assert.deepEqual(extractModelIds(text), ["grok-4.7"]);
    assert.deepEqual(extractFamilies(text).sort(), ["claude", "grok"]);
  });

  it("finds cloud agent ids in a pull request footer", () => {
    const body =
      "Open https://cursor.com/agents/bc-16129e48-aaba-46ea-889f-86d425cadc91";
    assert.deepEqual(extractAgentIds(body), [
      "bc-16129e48-aaba-46ea-889f-86d425cadc91",
    ]);
  });
});

describe("selectReviewerModel", () => {
  it("reviews Grok-authored code with a non-Grok model", () => {
    const result = selectReviewerModel({ authorModelIds: ["grok-4.7"] });
    assert.equal(result.reviewer.family === "grok", false);
    assert.notEqual(result.reviewer.id, "grok-4.7");
  });

  it("reviews Claude-authored code with a non-Claude model", () => {
    const result = selectReviewerModel({
      authorModelIds: ["claude-opus-5-6"],
    });
    assert.notEqual(result.reviewer.family, "claude");
    assert.notEqual(result.reviewer.id, "claude-opus-5-6");
  });

  it("reviews GPT-authored code with a non-OpenAI model", () => {
    const result = selectReviewerModel({ authorModelIds: ["gpt-6.3-astra"] });
    assert.notEqual(result.reviewer.family, "openai");
  });

  it("skips every family that contributed to the change", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7", "claude-sonnet-5-6"],
    });
    assert.equal(["grok", "claude"].includes(result.reviewer.family), false);
  });

  it("uses Claude Opus when the author model is unknown", () => {
    const result = selectReviewerModel({});
    assert.equal(result.reviewer.id, "claude-opus-5-6");
  });

  it("honors the models the API key can actually launch", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7"],
      availableModelIds: ["grok-4.7", "gpt-6.3-astra"],
    });
    assert.equal(result.reviewer.id, "gpt-6.3-astra");
  });

  it("throws when every available model wrote the change", () => {
    assert.throws(
      () =>
        selectReviewerModel({
          authorModelIds: ["grok-4.7"],
          availableModelIds: ["grok-4.7"],
        }),
      /No reviewer model is available/,
    );
  });
});
