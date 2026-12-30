import assert from "node:assert/strict";
import { test } from "node:test";
import { handOverNewMail } from "../bot/lib/new-mail.js";

function harness(calendarConnected = true, reply?: Record<string, unknown>) {
  const store = new Map<string, unknown>();
  const inbox = [{ id: "a", subject: "SMS appointment" }];
  const runs: string[] = [];
  const host = {
    kv: {
      get: async (key: string) => store.get(key),
      put: async (key: string, value: string[]) => void store.set(key, value),
    },
    mcp: {
      names: () => ["account", "calendar"],
      listTools: async (connection: string) =>
        connection === "account"
          ? [{ name: "Gmail-search_emails" }]
          : calendarConnected
            ? [{ name: "Google-calendar-create_event" }]
            : [],
      callTool: async (_connection: string, _tool: string, args?: Record<string, unknown>) => {
        const start = Number(args?.pageToken ?? 0);
        const end = start + Number(args?.maxResults);
        const page = {
          messages: inbox.slice(start, end),
          ...(end < inbox.length ? { nextPageToken: String(end) } : {}),
        };
        return { content: [{ type: "text", text: JSON.stringify(page) }], ...reply };
      },
    },
  };
  const scan = () => handOverNewMail(host, async (message) => runs.push(message));
  return { scan, inbox, runs, store };
}

test("starts a run for new mail only", async () => {
  const { scan, inbox, runs } = harness();
  assert.equal(await scan(), 1);
  assert.equal(await scan(), 0);
  assert.equal(runs.length, 1);
  inbox.unshift({ id: "b", subject: "Clinic" });
  assert.equal(await scan(), 1);
  assert.match(runs[1], /"id":"b"/);
  assert.doesNotMatch(runs[1], /"id":"a"/);
});

test("keeps mail unseen until the calendar is connected", async () => {
  const { scan, runs, store } = harness(false);
  await assert.rejects(scan(), /create_event/);
  assert.equal(runs.length, 0);
  assert.equal(store.size, 0);
});

test("reads messages from structuredContent when there is no text", async () => {
  const { scan, runs } = harness(true, {
    content: [],
    structuredContent: { messages: [{ id: "s" }] },
  });
  assert.equal(await scan(), 1);
  assert.match(runs[0], /"id":"s"/);
});

test("an unexpected format fails instead of looking like an empty inbox", async () => {
  for (const content of [[], [{ type: "text", text: '{"results":[]}' }]]) {
    const { scan, store } = harness(true, { content });
    await assert.rejects(scan(), /unexpected format/);
    assert.equal(store.size, 0);
  }
});

test("hands over unseen mail beyond the first page", async () => {
  const { scan, inbox, runs } = harness();
  await scan();
  for (let n = 0; n < 35; n += 1) {
    inbox.push({ id: `old-${n}`, subject: "Older" });
  }
  assert.equal(await scan(), 35);
  assert.match(runs[1], /"id":"old-34"/);
  assert.equal(await scan(), 0);
});
