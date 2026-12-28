import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { planAppointmentWindows } from "../lib/windows.js";

export default defineTool({
  description:
    "Compute the Asia/Jerusalem calendar windows for an appointment: busy block from 90 minutes before start through at least 60 minutes after start, the evening-before reminder, and the weekend-before reminder. Does not write the calendar.",
  effect: "read",
  inputSchema: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    durationMinutes: z.number().int().positive().optional(),
  }),
  async execute(input) {
    return planAppointmentWindows(input);
  },
});
