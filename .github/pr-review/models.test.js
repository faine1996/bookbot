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
    assert.equal(familyOf("grok-4.6"), "grok");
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

  it("reads spaced model names such as Grok 4.7", () => {
    assert.deepEqual(extractModelIds("Wrote this with Grok 4.7"), ["grok-4.7"]);
  });

  it("ignores words that are not model versions", () => {
    assert.deepEqual(extractModelIds("Grok-authored change"), []);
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
  it("reviews Grok 4.7 code with older Grok 4.6", () => {
    const result = selectReviewerModel({ authorModelIds: ["grok-4.7"] });
    assert.equal(result.reviewer.id, "grok-4.6");
  });

  it("reviews Grok 4.6 code with older Grok 4.5", () => {
    const result = selectReviewerModel({ authorModelIds: ["grok-4.6"] });
    assert.equal(result.reviewer.id, "grok-4.5");
  });

  it("reviews Grok 4.5 code with a different Grok model", () => {
    const result = selectReviewerModel({ authorModelIds: ["grok-4.5"] });
    assert.equal(result.reviewer.id, "grok-4.6");
  });

  it("reviews Claude-authored code with Grok 4.6", () => {
    const result = selectReviewerModel({
      authorModelIds: ["claude-opus-5-6"],
    });
    assert.equal(result.reviewer.id, "grok-4.6");
  });

  it("skips every Grok version that wrote the change", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7", "grok-4.6"],
    });
    assert.equal(result.reviewer.id, "grok-4.5");
  });

  it("uses Grok 4.6 when the author model is unknown", () => {
    const result = selectReviewerModel({});
    assert.equal(result.reviewer.id, "grok-4.6");
  });

  it("honors the models the API key can actually launch", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7"],
      availableModelIds: ["grok-4.7", "grok-4.5"],
    });
    assert.equal(result.reviewer.id, "grok-4.5");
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

  it("skips a reviewer the API already rejected", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7"],
      excludeModelIds: ["grok-4.6"],
    });
    assert.equal(result.reviewer.id, "grok-4.5");
  });

  it("ignores an empty available-model list", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7"],
      availableModelIds: [],
    });
    assert.equal(result.reviewer.id, "grok-4.6");
  });

  it("does not review a Grok-authored change with Grok when the version is unknown", () => {
    const result = selectReviewerModel({ authorFamilies: ["grok"] });
    assert.equal(result.reviewer.id, "composer-2.5");
  });

  it("does not treat a non-version token as a known Grok version", () => {
    const result = selectReviewerModel({ authorModelIds: ["grok-authored"] });
    assert.equal(result.reviewer.id, "composer-2.5");
  });

  it("does not review a suffixed author id with the same model", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.6-high"],
    });
    assert.equal(result.reviewer.id, "grok-4.5");
  });

  it("accepts a catalog id that adds a suffix to the reviewer id", () => {
    const result = selectReviewerModel({
      authorModelIds: ["grok-4.7"],
      availableModelIds: ["grok-4.6-high", "grok-4.7"],
    });
    assert.equal(result.reviewer.id, "grok-4.6");
  });
});
