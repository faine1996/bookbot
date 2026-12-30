import { defineConnection } from "@grok/agent-sdk/connections";

// Lives here, not in host-connections/, so the deploy manifest lists it.
// `effects` and `authorizeToolCall` limit only the tools the model sees and
// calls. host.mcp still lists and calls create_event, so book_appointment works.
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
