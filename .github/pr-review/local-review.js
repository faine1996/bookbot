"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

async function main() {
  const promptFile = process.env.REVIEW_PROMPT_FILE;
  const outputFile = process.env.REVIEW_OUT;
  const modelId = process.env.REVIEW_MODEL;
  const apiKey = String(process.env.CURSOR_API_KEY || "").trim();
  if (!promptFile || !outputFile || !modelId || !apiKey) {
    throw new Error("REVIEW_PROMPT_FILE, REVIEW_OUT, REVIEW_MODEL, and CURSOR_API_KEY are required");
  }

  const prompt = fs.readFileSync(promptFile, "utf8");
  console.error("local review: importing sdk");
  const { Agent, JsonlLocalAgentStore } = await import("@cursor/sdk");
  console.error("local review: sdk imported");
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-review-store-"));
  console.error(`local review: starting ${modelId}`);
  const result = await Agent.prompt(prompt, {
    apiKey,
    model: { id: modelId },
    tools: ["read", "grep", "glob", "ls"],
    local: {
      cwd: process.env.GITHUB_WORKSPACE || process.cwd(),
      sandboxOptions: { enabled: false },
      store: new JsonlLocalAgentStore(storeDir),
    },
  });

  if (!result || result.status !== "finished") {
    const detail =
      (result && result.error && (result.error.message || result.error.code)) ||
      (result && result.status) ||
      "local review did not finish";
    throw new Error(`Local review failed: ${detail}`);
  }

  const text = String(result.result || "").trim();
  if (!text) {
    throw new Error("Local review finished without any review text.");
  }
  fs.writeFileSync(outputFile, text);
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
