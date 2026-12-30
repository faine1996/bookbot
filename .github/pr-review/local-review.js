"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function redact(text) {
  let output = String(text || "");
  const key = String(process.env.CURSOR_API_KEY || "");
  if (key) output = output.split(key).join("[redacted]");
  const stripped = key.trim().replace(/^['"]|['"]$/g, "");
  if (stripped && stripped !== key) output = output.split(stripped).join("[redacted]");
  return output;
}

function cliPath() {
  if (process.env.CURSOR_AGENT_BIN) return process.env.CURSOR_AGENT_BIN;
  const installed = path.join(os.homedir(), ".local", "bin", "cursor-agent");
  if (fs.existsSync(installed)) return installed;
  return "cursor-agent";
}

function main() {
  const promptFile = process.env.REVIEW_PROMPT_FILE;
  const outputFile = process.env.REVIEW_OUT;
  const modelId = process.env.REVIEW_MODEL;
  const apiKey = String(process.env.CURSOR_API_KEY || "").trim();
  if (!promptFile || !outputFile || !modelId || !apiKey) {
    throw new Error("REVIEW_PROMPT_FILE, REVIEW_OUT, REVIEW_MODEL, and CURSOR_API_KEY are required");
  }

  const prompt = fs.readFileSync(promptFile, "utf8");
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const bin = cliPath();
  console.error(`cli review: starting ${modelId} with ${bin}`);

  const child = spawnSync(
    bin,
    [
      "-p",
      "--trust",
      "--mode",
      "ask",
      "--model",
      modelId,
      "--output-format",
      "text",
      "--workspace",
      workspace,
      prompt,
    ],
    {
      cwd: workspace,
      encoding: "utf8",
      timeout: 20 * 60 * 1000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CURSOR_API_KEY: apiKey,
      },
    },
  );

  const stdout = String(child.stdout || "").trim();
  const stderr = String(child.stderr || "").trim();
  if (stderr) console.error(redact(stderr));
  if (child.error) {
    throw new Error(`CLI review failed: ${child.error.message}`);
  }
  if (child.signal) {
    throw new Error(`CLI review crashed with ${child.signal}.`);
  }
  if (child.status !== 0) {
    throw new Error(`CLI review failed: ${redact(stderr || stdout || `exit ${child.status}`)}`);
  }
  if (!stdout) {
    throw new Error("CLI review finished without any review text.");
  }
  fs.writeFileSync(outputFile, stdout);
}

try {
  main();
} catch (error) {
  console.error(redact(error && error.message ? error.message : error));
  process.exit(1);
}
