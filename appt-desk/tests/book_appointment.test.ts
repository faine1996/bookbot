import assert from "node:assert/strict";
import { test } from "node:test";
import bookAppointment from "../bot/tools/book_appointment.js";
import { addJerusalemDays, jerusalemDateOf } from "../bot/lib/jerusalem.js";

type Call = Record<string, unknown>;

function harness(options: { failOnCall?: number } = {}) {
  const store = new Map<string, unknown>();
  const calls: Call[] = [];
  let attempts = 0;
  const ctx = {
    session: { purpose: "live" },
    host: {
      kv: {
        get: async (key: string) => structuredClone(store.get(key)),
        put: async (key: string, value: unknown) => void store.set(key, structuredClone(value)),
      },
      mcp: {
        names: () => ["account", "calendar"],
        listTools: async () => [
          { name: "Google-calendar-create_events" },
          { name: "Google-calendar-create_event" },
        ],
        callTool: async (_connection: string, tool: string, args: Call) => {
          attempts += 1;
          assert.equal(tool, "Google-calendar-create_event");
          if (attempts === options.failOnCall) {
            return { isError: true, content: [{ type: "text", text: "boom" }] };
          }
          calls.push(args);
          return { content: [{ type: "text", text: "{}" }] };
        },
      },
    },
  };
  const book = (input: Record<string, unknown>) =>
    (bookAppointment as unknown as {
      execute(input: unknown, ctx: unknown): Promise<Record<string, unknown>>;
    }).execute(input, ctx);
  return { book, calls };
}

const date = addJerusalemDays(jerusalemDateOf(new Date()), 30);

test("writes three free popup reminders", async () => {
  const { book, calls } = harness();
  await book({ title: "Dentist", date, time: "10:00" });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.availability, "free");
    assert.deepEqual(call.reminders, [{ method: "popup", minutes: 0 }]);
  }
});

test("a rescan with a reworded title adds nothing", async () => {
  const { book, calls } = harness();
  await book({ title: "Dentist", date, time: "10:00" });
  const again = await book({ title: "Dr Cohen dental visit", date, time: "10:00" });
  assert.equal(again.alreadyBooked, true);
  assert.equal(calls.length, 3);
});

test("a later yes adds only the weekend reminder", async () => {
  const { book, calls } = harness();
  await book({ title: "Dentist", date, time: "10:00" });
  const yes = await book({ title: "Dentist", date, time: "10:00", includeWeekendBefore: true });
  assert.deepEqual(yes.added, ["weekend"]);
  assert.equal(calls.length, 4);
});

test("a retry after a failed write does not duplicate", async () => {
  const { book, calls } = harness({ failOnCall: 2 });
  await assert.rejects(book({ title: "Dentist", date, time: "10:00" }), /boom/);
  await book({ title: "Dentist", date, time: "10:00" });
  assert.equal(new Set(calls.map((call) => call.startTime)).size, 3);
  assert.equal(calls.length, 3);
});

test("a past appointment writes nothing", async () => {
  const { book, calls } = harness();
  const result = await book({ title: "Dentist", date: "2020-01-12", time: "10:00" });
  assert.equal(result.inPast, true);
  assert.equal(calls.length, 0);
});
