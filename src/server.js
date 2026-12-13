import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { TOOLS } from './tools/index.js';
import { formatToolError, formatToolResult } from './lib/response.js';
import { readByokConfig, redactSecrets } from './lib/academic-byok.js';

export const SERVER_NAME = 'jikeyan-research-mcp';
export const SERVER_VERSION = '2.1.0';

const NETWORK_TOOLS = new Set([
  'lookup_doi_pmid',
  'search_open_access',
  'search_multi_source_literature',
  'read_oa_paper_fulltext_slice',
  'explore_citation_graph',
  'verify_and_auto_cite',
  'search_clinical_trials_gov'
]);

/**
 * Create the MCP server with all 37 tools registered.
 * @param {{fetchImpl?: typeof globalThis.fetch, env?: Record<string, string|undefined>}} [deps] optional fetch / environment injection for tests
 */
export function createServer(deps = {}) {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: { listChanged: false } } }
  );
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});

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
        return formatToolError(redactSecrets(error?.message ?? String(error), cfg));
      }
    });
  }
  return server;
}
