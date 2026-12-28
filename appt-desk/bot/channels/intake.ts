import { defineChannel, POST } from "@grok/agent-sdk/channels";
import { z } from "zod";

export default defineChannel({
  routes: [
    POST("/message", {
      description: "Hand an SMS, dictated note, or typed appointment to the agent",
      bodySchema: z.object({
        text: z.string().min(1),
        source: z.enum(["sms", "voice", "typed", "email"]).optional(),
      }),
      handler: async (_request, { send, waitUntil, body }) => {
        const source = body.source ?? "typed";
        waitUntil(
          send(
            `New ${source} appointment message. Extract the appointment and follow the appointment skill.\n\n${body.text}`,
            { title: `${source} appointment` },
          ),
        );
        return new Response(null, { status: 202 });
      },
    }),
  ],
});
