"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PROBE_TIMEOUT_MS = 90 * 1000;

function clip(text, limit = 4000) {
  const value = String(text || "").trim();
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n[truncated]`;
}

function platformPackage() {
  const name = `@cursor/sdk-${process.platform}-${process.arch}`;
  try {
    const pkg = require(`${name}/package.json`);
    return { name, version: pkg.version };
  } catch (error) {
    return { name, error: error.message };
  }
}

async function runProbe(mode) {
  if (mode === "import") {
    const sdk = await import("@cursor/sdk");
    console.log(
      JSON.stringify({
        imported: ["Agent", "JsonlLocalAgentStore"].filter((key) => key in sdk),
        platformPackage: platformPackage(),
      }),
    );
    return;
  }

  const apiKey = String(process.env.CURSOR_API_KEY || "").trim();
  if (!apiKey) throw new Error("CURSOR_API_KEY is required");

  const { Agent, JsonlLocalAgentStore } = await import("@cursor/sdk");
  console.error(`probe ${mode}: sdk imported`);

  if (mode === "local") {
    const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-review-diag-"));
    const result = await Agent.prompt("Reply with the single word OK. Do not use tools.", {
      apiKey,
      model: { id: "grok-4.6" },
      tools: [],
      local: {
        cwd: process.env.GITHUB_WORKSPACE || process.cwd(),
        sandboxOptions: { enabled: false },
        store: new JsonlLocalAgentStore(storeDir),
      },
    });
    console.log(
      JSON.stringify({
        status: result && result.status,
        result: result && result.result,
        error: result && result.error ? result.error.message || result.error.code : null,
      }),
    );
    return;
  }

  if (mode === "cloud") {
    const repo = process.env.GITHUB_REPOSITORY;
    if (!repo) throw new Error("GITHUB_REPOSITORY is required");
    const result = await Agent.prompt("Reply with the single word OK. Do not edit files.", {
      apiKey,
      model: { id: "grok-4.6" },
      cloud: {
        repos: [{ url: `https://github.com/${repo}` }],
        autoCreatePR: false,
        workOnCurrentBranch: false,
        skipReviewerRequest: true,
      },
    });
    console.log(
      JSON.stringify({
        status: result && result.status,
        result: result && result.result,
        error: result && result.error ? result.error.message || result.error.code : null,
      }),
    );
    return;
  }

  throw new Error(`Unknown probe: ${mode}`);
}

function runChild(mode) {
  const started = Date.now();
  const child = spawnSync(process.execPath, [__filename, mode], {
    encoding: "utf8",
    timeout: PROBE_TIMEOUT_MS,
    env: process.env,
  });
  return {
    probe: mode,
    ms: Date.now() - started,
    status: child.status,
    signal: child.signal,
    error: child.error ? child.error.message : null,
    stdout: clip(child.stdout),
    stderr: clip(child.stderr),
  };
}

async function main() {
  const mode = process.argv[2];
  if (mode) {
    await runProbe(mode);
    return;
  }

  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        platformPackage: platformPackage(),
      },
      null,
      2,
    ),
  );

  for (const probe of ["import", "local", "cloud"]) {
    const result = runChild(probe);
    console.log(JSON.stringify(result, null, 2));
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
