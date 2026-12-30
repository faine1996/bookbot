"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { isPersonalRepo } = require("./scan");
const { commentHasReviewedSha, reviewSkipReason, reviewedShaMarker } = require("./review");

function pull(overrides = {}) {
  return {
    state: "open",
    draft: false,
    user: { login: "faine1996" },
    head: { sha: "abc123", repo: { full_name: "faine1996/clock" } },
    ...overrides,
  };
}

describe("reviewSkipReason", () => {
  it("reviews a ready pull request the owner opened", () => {
    assert.equal(reviewSkipReason(pull(), "faine1996/clock"), "");
  });

  it("waits while the pull request is a draft", () => {
    assert.match(reviewSkipReason(pull({ draft: true }), "faine1996/clock"), /draft/);
  });

  it("skips a pull request opened by someone else", () => {
    assert.match(
      reviewSkipReason(pull({ user: { login: "someone-else" } }), "faine1996/clock"),
      /someone else/,
    );
  });

  it("skips a repository outside the personal account", () => {
    assert.match(
      reviewSkipReason(
        pull({
          user: { login: "work-org" },
          head: { repo: { full_name: "work-org/service" } },
        }),
        "work-org/service",
      ),
      /personal account/,
    );
  });
});

describe("reviewed sha", () => {
  it("recognizes a comment that already reviewed this commit", () => {
    const body = `${reviewedShaMarker("abc123")}\nIndependent review`;
    assert.equal(commentHasReviewedSha(body, "abc123"), true);
    assert.equal(commentHasReviewedSha(body, "def456"), false);
  });
});

describe("isPersonalRepo", () => {
  it("keeps an owned personal repository", () => {
    assert.equal(
      isPersonalRepo({
        owner: { login: "faine1996" },
        fork: false,
        archived: false,
      }),
      true,
    );
  });

  it("drops a work repository, a fork, and an archived repository", () => {
    assert.equal(
      isPersonalRepo({ owner: { login: "work-org" }, fork: false, archived: false }),
      false,
    );
    assert.equal(
      isPersonalRepo({ owner: { login: "faine1996" }, fork: true, archived: false }),
      false,
    );
    assert.equal(
      isPersonalRepo({ owner: { login: "faine1996" }, fork: false, archived: true }),
      false,
    );
  });
});
