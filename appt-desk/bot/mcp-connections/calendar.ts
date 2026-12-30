import { defineConnection } from "@grok/agent-sdk/connections";

// Lives here, not in host-connections/, so the deploy manifest lists it.
// The gate keeps the model from writing events directly; host.mcp calls from
// book_appointment are not gated.
export default defineConnection({
  cursorAccount: true,
  servers: ["Google-calendar", "Google Calendar"],
  advertiseTools: true,
  effects: "read",
  optional: true,
  authorizeToolCall: () => ({
    allow: false,
    reason: "Use book_appointment for the calendar.",
  }),
});
