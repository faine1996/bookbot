import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { connectionName, parseMcpJson, resolveToolName } from "../lib/mcp.js";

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
    const tool = await resolveToolName(ctx.host.mcp, connection, [
      "search_emails",
      "Gmail/search_emails",
    ]);
    const result = await ctx.host.mcp.callTool(connection, tool, {
      query: query ?? "in:inbox newer_than:2d",
      maxResults: maxResults ?? 15,
    });
    if (result.isError) {
      throw new Error("Gmail search failed. Connect Gmail on the deployed agent.");
    }
    return {
      query: query ?? "in:inbox newer_than:2d",
      messages: JSON.stringify(parseMcpJson(result)),
    };
  },
});
