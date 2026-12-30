import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { JERUSALEM_TIME_ZONE } from "../lib/jerusalem.js";
import { connectionName, mcpText, resolveToolName } from "../lib/mcp.js";
import { planAppointmentWindows, type TimedWindow } from "../lib/windows.js";

const inputSchema = z.object({
  title: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().positive().optional(),
  location: z.string().optional(),
  notes: z.string().optional(),
  includeWeekendBefore: z.boolean().optional(),
  source: z.string().optional(),
});

// Keyed by start time only: each mail scan may word the same appointment's title differently.
function dedupeKey(input: { date: string; time: string }): string {
  return `booked:${input.date}:${input.time}`;
}

type Slot = "before" | "appointment" | "evening" | "weekend";

type BookingRecord = {
  title: string;
  date: string;
  time: string;
  written: Slot[];
};

type CalendarMcp = {
  names(): string[];
  listTools(connectionName: string): Promise<Array<{ name: string }>>;
  callTool(
    connectionName: string,
    toolName: string,
    args?: Record<string, unknown>,
  ): Promise<{
    content: Array<{ type: string; text?: string; [key: string]: unknown }>;
    isError?: boolean;
    structuredContent?: unknown;
  }>;
};

async function createReminderEvent(
  mcp: CalendarMcp,
  connection: string,
  tool: string,
  event: {
    summary: string;
    startTime: string;
    endTime: string;
    description: string;
    location?: string;
  },
): Promise<void> {
  const result = await mcp.callTool(connection, tool, {
    calendarId: "primary",
    summary: event.summary,
    startTime: event.startTime,
    endTime: event.endTime,
    timeZone: JERUSALEM_TIME_ZONE,
    description: event.description,
    location: event.location,
    sendUpdates: "none",
    availability: "free",
    useDefaultReminders: false,
    reminders: [{ method: "popup", minutes: 0 }],
  });
  if (result.isError) {
    throw new Error(
      `Calendar write failed for "${event.summary}": ${mcpText(result) || "no detail"}`,
    );
  }
}

export default defineTool({
  description:
    "Write free calendar reminders for an appointment in Asia/Jerusalem. Creates reminders 90 minutes before, at the start, and at 20:00 the evening before. Adds the weekend-before reminder only when includeWeekendBefore is true, also for an appointment that is already booked. Skips reminders that already exist and times that have passed. Does not mark the time as busy.",
  effect: "idempotent",
  inputSchema,
  dryRunResult: (input) => ({
    booked: false,
    dryRun: true,
    windows: planAppointmentWindows(input),
  }),
  async execute(input, ctx) {
    const windows = planAppointmentWindows(input);
    const key = dedupeKey(input);

    if (ctx.session.purpose === "eval" || ctx.session.dryRun) {
      return {
        booked: false,
        skippedWrite: true,
        reason: "Eval or dry-run sessions do not write the calendar.",
        key,
        windows,
      };
    }

    const now = Date.now();
    if (Date.parse(windows.appointmentStart) <= now) {
      return {
        booked: false,
        inPast: true,
        reason: "The appointment start has already passed.",
        windows,
      };
    }

    const existing = (await ctx.host.kv.get(key)) as BookingRecord | undefined;
    const record: BookingRecord = existing ?? {
      title: input.title,
      date: input.date,
      time: input.time,
      written: [],
    };

    const notes = [
      `Appointment start: ${windows.appointmentStart} (${JERUSALEM_TIME_ZONE})`,
      input.source ? `Source: ${input.source}` : null,
      input.notes ?? null,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");

    const wanted: Array<{ slot: Slot; summary: string; window: TimedWindow }> = [
      { slot: "evening", summary: `Tomorrow ${record.time}: ${record.title}`, window: windows.eveningBefore },
      { slot: "before", summary: `In 90 minutes: ${record.title}`, window: windows.before },
      { slot: "appointment", summary: record.title, window: windows.appointment },
    ];
    if (input.includeWeekendBefore) {
      wanted.unshift({
        slot: "weekend",
        summary: `${record.date} ${record.time}: ${record.title}`,
        window: windows.weekendBefore,
      });
    }

    const missing = wanted.filter(({ slot }) => !record.written.includes(slot));
    const skippedPast = missing
      .filter(({ window }) => Date.parse(window.start) <= now)
      .map(({ slot }) => slot);
    const toWrite = missing.filter(({ slot }) => !skippedPast.includes(slot));

    if (toWrite.length === 0) {
      return {
        booked: false,
        alreadyBooked: true,
        existing: record,
        skippedPast,
        windows,
      };
    }

    const connection = connectionName(ctx.host.mcp, ["calendar"]);
    const tool = await resolveToolName(ctx.host.mcp, connection, ["create_event"]);

    const added: Slot[] = [];
    for (const { slot, summary, window } of toWrite) {
      await createReminderEvent(ctx.host.mcp, connection, tool, {
        summary,
        startTime: window.start,
        endTime: window.end,
        description: notes,
        location: input.location,
      });
      // Saved after every write so a retry adds only what is still missing.
      record.written.push(slot);
      await ctx.host.kv.put(key, record);
      added.push(slot);
    }

    return { booked: true, title: record.title, added, skippedPast, windows };
  },
});
