"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { isPersonalRepo } = require("./scan");
const {
  COMMENT_MARKER,
  commentHasRecentReviewStart,
  commentHasReviewedSha,
  reviewHasFindings,
  isTrustedHookComment,
  reviewSkipReason,
  reviewedShaMarker,
  reviewStartedShaMarker,
} = require("./review");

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
  it("recognizes a hook comment that already reviewed this commit", () => {
    const body = `${COMMENT_MARKER}\n${reviewedShaMarker("abc123")}\nIndependent review`;
    assert.equal(commentHasReviewedSha(body, "abc123"), true);
    assert.equal(commentHasReviewedSha(body, "def456"), false);
  });

  it("ignores a sha marker that is not on the hook comment", () => {
    assert.equal(commentHasReviewedSha(reviewedShaMarker("abc123"), "abc123"), false);
  });

  it("trusts only the hook comment from the review account", () => {
    const authors = new Set(["faine1996", "github-actions[bot]"]);
    assert.equal(
      isTrustedHookComment(
        { body: `${COMMENT_MARKER}\nreview`, user: { login: "faine1996" } },
        authors,
      ),
      true,
    );
    assert.equal(
      isTrustedHookComment(
        { body: `${COMMENT_MARKER}\n${reviewedShaMarker("abc123")}`, user: { login: "someone-else" } },
        authors,
      ),
      false,
    );
  });

  it("treats a recent start marker as in progress and an old one as unfinished", () => {
    const comment = {
      body: `${COMMENT_MARKER}\n${reviewStartedShaMarker("abc123")}`,
      updated_at: "2026-12-30T12:30:00Z",
    };
    const now = Date.parse("2026-12-30T13:00:00Z");
    assert.equal(commentHasRecentReviewStart(comment, "abc123", now), true);
    assert.equal(
      commentHasRecentReviewStart(comment, "abc123", Date.parse("2026-12-30T14:00:00Z")),
      false,
    );
  });

  it("treats a started review as finished once the reviewer posts findings", () => {
    const authors = new Set(["github-actions[bot]"]);
    const comments = [
      {
        body: `${COMMENT_MARKER}\n${reviewStartedShaMarker("abc123")}\n## Independent PR review started`,
        user: { login: "github-actions[bot]" },
        created_at: "2026-12-30T12:00:00Z",
      },
      {
        body: "Independent review by grok-4.6.\n\nNo obvious logic flaw.",
        user: { login: "cursor[bot]" },
        created_at: "2026-12-30T12:05:00Z",
      },
    ];
    assert.equal(reviewHasFindings(comments, "abc123", authors), true);
    assert.equal(reviewHasFindings(comments.slice(0, 1), "abc123", authors), false);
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
