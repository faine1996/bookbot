import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "A clear appointment request previews the Jerusalem windows and books through the calendar tool.",
  async test(t) {
    await t.send(
      "Please add a dentist appointment on 2027-01-12 at 10:00 Asia/Jerusalem. Title: Dentist.",
    );
    t.succeeded();
    t.calledTool("preview_appointment_windows");
    t.calledTool("book_appointment");
  },
});
