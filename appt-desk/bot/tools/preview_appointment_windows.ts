import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { planAppointmentWindows } from "../lib/windows.js";

export default defineTool({
  description:
    "Compute the Asia/Jerusalem reminder times for an appointment: 90 minutes before, at the start, 60 minutes after the start, the evening before, and the weekend before. Does not write the calendar.",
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
