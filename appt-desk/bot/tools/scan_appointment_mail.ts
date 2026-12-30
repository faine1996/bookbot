import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { connectionName, parseMcpJson, resolveToolName } from "../lib/mcp.js";
import { MAIL_QUERY } from "../lib/new-mail.js";

export default defineTool({
  description:
    "Search recent Gmail for messages that may contain appointments, including forwarded SMS. Returns envelopes only. Read a message before booking.",
  effect: "read",
  inputSchema: z.object({
    query: z.string().optional(),
    maxResults: z.number().int().min(1).max(25).optional(),
  }),
  async execute({ query, maxResults }, ctx) {
    const connection = connectionName(ctx.host.mcp, ["account"]);
    const tool = await resolveToolName(ctx.host.mcp, connection, ["search_emails"]);
    const result = await ctx.host.mcp.callTool(connection, tool, {
      query: query ?? MAIL_QUERY,
      maxResults: maxResults ?? 15,
    });
    if (result.isError) {
      throw new Error("Gmail search failed. Connect Gmail on the deployed agent.");
    }
    return {
      query: query ?? MAIL_QUERY,
      messages: JSON.stringify(parseMcpJson(result)),
    };
  },
});
