import { z } from 'zod';
import {
  BYOK_CHANNELS,
  VERSION,
  byokFlags,
  rateLimitTier,
  readByokConfig
} from '../lib/academic-byok.js';
import { FREE_CITATION_TOOL, readHostedConfig } from '../lib/hosted-tools.js';

export const name = 'get_academic_byok_status';
export const title = 'Optional Academic BYOK status and free-key guide';
export const description = 'Zero-network, instant diagnostic that reports which optional credential channels are active for this local installation. Returns boolean configured flags only for OPENALEX_API_KEY, OPENALEX_MAILTO, NCBI_API_KEY, NCBI_EMAIL, SEMANTIC_SCHOLAR_API_KEY, UNPAYWALL_EMAIL and CROSSREF_MAILTO, plus a jikeyan_tool_api_key boolean for the explicit-opt-in hosted pilot, the resulting rate-limit tier, and the official free registration URL for each channel so an AI agent can guide a user to higher throughput in seconds. Every channel is optional: with empty environment variables the server remains 100% zero-auth and all other 40 tools work unchanged. Raw key values and e-mail addresses are never read into the response, logged or transmitted to any Jikeyan server; only true/false flags are exposed.';
export const inputSchema = z.object({
  verbose: z.boolean().default(true).describe('Include the per-channel unlock description and official free registration URL.')
}).strict();

const FREE_NOTE = 'All listed academic keys are free at the official provider and stored only in your local environment. Nothing is sent to Jikeyan servers.';

/** @param {{env?: Record<string, string|undefined>}} [deps] */
export async function run(params = {}, deps = {}) {
  const { verbose } = inputSchema.parse(params);
  const env = deps.env ?? globalThis.process?.env ?? {};
  const cfg = readByokConfig(env);
  const hosted = readHostedConfig(env);
  const flags = byokFlags(cfg);
  const tier = rateLimitTier(cfg);

  const channels = {};
  for (const channel of BYOK_CHANNELS) {
    channels[channel.key] = {
      configured: flags[channel.key],
      env_var: channel.env,
      ...(verbose ? { unlocks: channel.unlocks, registration_url: channel.registration } : {})
    };
  }
  channels.jikeyan_tool_api_key = {
    configured: hosted.enabled,
    env_var: 'JIKEYAN_TOOL_API_KEY',
    kind: 'hosted_pilot',
    ...(verbose ? {
      unlocks: 'Explicit-opt-in Jikeyan Hosted Tool API pilot: free quote dry-runs plus reference-check jobs billed in prepaid points.',
      registration_url: 'https://jikeyan.cn/tools/'
    } : {})
  };

  const active = Object.entries(channels).filter(([, channel]) => channel.configured).map(([key]) => key);
  const totalChannels = Object.keys(channels).length;

  const data = {
    tool: name,
    version: VERSION,
    zero_auth_default: true,
    optional_byok: true,
    jikeyan_tool_api_key: hosted.enabled,
    active_channels: active,
    active_count: active.length,
    total_channels: totalChannels,
    academic_byok_channels: BYOK_CHANNELS.length,
    channels,
    rate_limit_tier: tier,
    hosted_tools: {
      pilot: true,
      opt_in: true,
      jikeyan_tool_api_key: hosted.enabled,
      base_url: hosted.baseUrl,
      spend_gate: 'run_hosted_reference_check requires a quote_id, a max_points ceiling and confirm_spend: true.',
      free_alternative: FREE_CITATION_TOOL,
      tools: [
        'quote_hosted_reference_check',
        'run_hosted_reference_check',
        'get_hosted_reference_check_job',
        'get_hosted_tool_credits'
      ]
    },
    security: 'Only boolean configured flags are returned. API key values and e-mail addresses are never read into a response, logged or sent to Jikeyan servers; they stay in your local environment.',
    quickstart: [
      'Set the optional academic variables you want in your local MCP client environment, for example OPENALEX_API_KEY and UNPAYWALL_EMAIL.',
      'Set JIKEYAN_TOOL_API_KEY only if you explicitly opt in to the hosted tool pilot; leave it unset to stay fully zero-auth.',
      'Restart the MCP client so the server process inherits the new environment.',
      'Call get_academic_byok_status again to confirm the configured flags are true.',
      FREE_NOTE
    ],
    links: {
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/',
      repository: 'https://github.com/871922384/jikeyan-research-mcp'
    },
    compliance: 'Zero-network status check for optional local credential channels only. No credential value is ever returned, logged or transmitted; the zero-auth default remains fully functional. No paywall or publisher access-control circumvention and no JCR, impact factor, quartile or ranking claims.'
  };

  const markdown = [
    `# Academic BYOK status (v${VERSION})`,
    '',
    `- Optional channels active: **${active.length}/${totalChannels}** (${BYOK_CHANNELS.length} academic BYOK + 1 hosted pilot) · rate-limit tier: **${tier.tier}** (${tier.multiplier})`,
    `- ${tier.description}`,
    `- Hosted tool pilot key (\`JIKEYAN_TOOL_API_KEY\`): **${hosted.enabled ? 'configured' : 'not configured'}** · base URL ${hosted.baseUrl}${hosted.enabled ? '' : ` · the free zero-auth \`${FREE_CITATION_TOOL}\` works without it`}`,
    '',
    '| Channel | Environment variable | Configured | Free registration |',
    '| --- | --- | --- | --- |',
    ...Object.entries(channels).map(([key, channel]) => `| ${key} | \`${channel.env_var}\` | ${channel.configured ? 'yes' : 'no'} | ${channel.registration_url ?? '-'} |`),
    '',
    `All ${totalChannels} channels are optional and read from the local process environment only. With none configured, every tool still works zero-auth. Only booleans are shown; key values and e-mail addresses are never returned.`,
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
