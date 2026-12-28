type McpTextPart = { type: "text"; text: string };
type McpCallResult = {
  content: Array<McpTextPart | { type: string; [key: string]: unknown }>;
  isError?: boolean;
  structuredContent?: unknown;
};
type McpRegistry = {
  names(): string[];
  listTools(connectionName: string): Promise<Array<{ name: string }>>;
};

export function mcpText(result: McpCallResult): string {
  return result.content
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export function parseMcpJson(result: McpCallResult): unknown {
  const text = mcpText(result).trim();
  if (!text) {
    return result.structuredContent ?? null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { text };
  }
}

export async function resolveToolName(
  mcp: McpRegistry,
  connectionName: string,
  candidates: string[],
): Promise<string> {
  const tools = await mcp.listTools(connectionName);
  const names = tools.map((tool) => tool.name);
  for (const candidate of candidates) {
    const exact = names.find((name) => name === candidate);
    if (exact) {
      return exact;
    }
    const suffix = names.find((name) => name.endsWith(`/${candidate}`) || name.endsWith(`__${candidate}`) || name.endsWith(`.${candidate}`));
    if (suffix) {
      return suffix;
    }
  }
  throw new Error(
    `None of [${candidates.join(", ")}] were found on ${connectionName}. Available: ${names.join(", ") || "(none)"}`,
  );
}

export function connectionName(
  mcp: McpRegistry,
  candidates: string[],
): string {
  const names = mcp.names();
  for (const candidate of candidates) {
    if (names.includes(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Missing MCP connection. Looked for ${candidates.join(", ")}. Have: ${names.join(", ") || "(none)"}`,
  );
}
