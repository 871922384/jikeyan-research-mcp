import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { TOOLS } from './tools/index.js';
import { formatToolError, formatToolResult } from './lib/response.js';

export const SERVER_NAME = 'jikeyan-research-mcp';
export const SERVER_VERSION = '1.4.0';

const NETWORK_TOOLS = new Set(['lookup_doi_pmid', 'search_open_access']);

/**
 * Create the MCP server with all 17 tools registered.
 * @param {{fetchImpl?: typeof globalThis.fetch}} [deps] optional fetch injection for tests
 */
export function createServer(deps = {}) {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: { listChanged: false } } }
  );

  for (const tool of TOOLS) {
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: !NETWORK_TOOLS.has(tool.name),
        openWorldHint: NETWORK_TOOLS.has(tool.name)
      }
    }, async args => {
      try {
        const { data, markdown } = await tool.run(args, deps);
        return formatToolResult(data, markdown);
      } catch (error) {
        return formatToolError(error?.message ?? String(error));
      }
    });
  }
  return server;
}
