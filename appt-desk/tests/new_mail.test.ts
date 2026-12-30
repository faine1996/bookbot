import assert from "node:assert/strict";
import { test } from "node:test";
import { handOverNewMail } from "../bot/lib/new-mail.js";

function harness(calendarConnected = true) {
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
      callTool: async () => ({
        content: [{ type: "text", text: JSON.stringify({ messages: inbox }) }],
      }),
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
