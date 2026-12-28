import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { JERUSALEM_TIME_ZONE } from "../lib/jerusalem.js";
import { connectionName, parseMcpJson, resolveToolName } from "../lib/mcp.js";
import { planAppointmentWindows } from "../lib/windows.js";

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

type BookInput = z.infer<typeof inputSchema>;

function dedupeKey(input: BookInput): string {
  const title = input.title.trim().toLowerCase().replace(/\s+/g, " ");
  return `booked:${input.date}:${input.time}:${title}`;
}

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

async function createEvent(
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
): Promise<string> {
  const result = await mcp.callTool(connection, tool, {
    calendarId: "primary",
    summary: event.summary,
    startTime: event.startTime,
    endTime: event.endTime,
    timeZone: JERUSALEM_TIME_ZONE,
    description: event.description,
    location: event.location,
    sendUpdates: "none",
    availability: "busy",
  });
  if (result.isError) {
    throw new Error(`Calendar write failed for "${event.summary}".`);
  }
  return JSON.stringify(parseMcpJson(result));
}

export default defineTool({
  description:
    "Write an appointment to the primary Google Calendar in Asia/Jerusalem. Creates the busy block and the evening-before reminder. Adds the weekend-before reminder only when includeWeekendBefore is true.",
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

    const existing = await ctx.host.kv.get(key);
    if (existing) {
      return {
        booked: false,
        alreadyBooked: true,
        key,
        existing,
        windows,
      };
    }

    const connection = connectionName(ctx.host.mcp, ["calendar"]);
    const tool = await resolveToolName(ctx.host.mcp, connection, [
      "create_event",
      "Google-calendar/create_event",
      "Google Calendar/create_event",
    ]);

    const notes = [
      `Appointment start: ${windows.appointmentStart} (${JERUSALEM_TIME_ZONE})`,
      input.source ? `Source: ${input.source}` : null,
      input.notes ?? null,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");

    const busy = await createEvent(ctx.host.mcp, connection, tool, {
      summary: input.title,
      startTime: windows.busyBlock.start,
      endTime: windows.busyBlock.end,
      description: notes,
      location: input.location,
    });

    const evening = await createEvent(ctx.host.mcp, connection, tool, {
      summary: `Reminder: ${input.title}`,
      startTime: windows.eveningBefore.start,
      endTime: windows.eveningBefore.end,
      description: `Evening reminder for ${input.title} at ${input.time} on ${input.date}.`,
      location: input.location,
    });

    let weekend: string | null = null;
    if (input.includeWeekendBefore) {
      weekend = await createEvent(ctx.host.mcp, connection, tool, {
        summary: `Weekend reminder: ${input.title}`,
        startTime: windows.weekendBefore.start,
        endTime: windows.weekendBefore.end,
        description: `Weekend-before reminder for ${input.title} at ${input.time} on ${input.date}.`,
        location: input.location,
      });
    }

    const record = {
      title: input.title,
      date: input.date,
      time: input.time,
      includeWeekendBefore: Boolean(input.includeWeekendBefore),
      windows,
    };
    await ctx.host.kv.put(key, record);

    return {
      booked: true,
      key,
      windows,
      events: { busy, evening, weekend },
    };
  },
});
