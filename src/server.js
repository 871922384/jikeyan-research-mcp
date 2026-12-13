import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { TOOLS } from './tools/index.js';
import { formatToolError, formatToolResult } from './lib/response.js';
import { readByokConfig, redactSecrets } from './lib/academic-byok.js';
import { readHostedConfig, redactHostedSecrets } from './lib/hosted-tools.js';

export const SERVER_NAME = 'jikeyan-research-mcp';
export const SERVER_VERSION = '2.3.0';

const NETWORK_TOOLS = new Set([
  'lookup_doi_pmid',
  'search_open_access',
  'search_multi_source_literature',
  'read_oa_paper_fulltext_slice',
  'explore_citation_graph',
  'verify_and_auto_cite',
  'search_clinical_trials_gov',
  'quote_hosted_reference_check',
  'run_hosted_reference_check',
  'get_hosted_reference_check_job',
  'get_hosted_tool_credits',
  'quote_hosted_manuscript_review',
  'run_hosted_manuscript_review',
  'recheck_hosted_manuscript_review'
]);

/** Per-tool annotation overrides where the default read-only shape is wrong. */
const ANNOTATION_OVERRIDES = {
  run_hosted_reference_check: { readOnlyHint: false, idempotentHint: true },
  run_hosted_manuscript_review: { readOnlyHint: false, idempotentHint: true },
  recheck_hosted_manuscript_review: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
};

/**
 * Create the MCP server with all 44 tools registered.
 * @param {{fetchImpl?: typeof globalThis.fetch, env?: Record<string, string|undefined>}} [deps] optional fetch / environment injection for tests
 */
export function createServer(deps = {}) {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: { listChanged: false } } }
  );
  const env = deps.env ?? globalThis.process?.env ?? {};
  const cfg = readByokConfig(env);
  const hostedCfg = readHostedConfig(env);

  for (const tool of TOOLS) {
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: !NETWORK_TOOLS.has(tool.name),
        openWorldHint: NETWORK_TOOLS.has(tool.name),
        ...ANNOTATION_OVERRIDES[tool.name]
      }
    }, async args => {
      try {
        const { data, markdown } = await tool.run(args, deps);
        return formatToolResult(data, markdown);
      } catch (error) {
        const message = redactSecrets(error?.message ?? String(error), cfg);
        return formatToolError(redactHostedSecrets(message, hostedCfg));
      }
    });
  }
  return server;
}
