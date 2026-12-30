import { defineSchedule } from "@grok/agent-sdk/schedules";
import intake from "../channels/intake.js";
import { handOverNewMail } from "../lib/new-mail.js";

export default defineSchedule({
  cron: "*/15 * * * *",
  async run({ host, receive, appAuth }) {
    await handOverNewMail(host, (message) => receive(intake, { message, auth: appAuth }));
  },
});
