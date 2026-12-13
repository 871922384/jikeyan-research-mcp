import { z } from 'zod';
import {
  BYOK_CHANNELS,
  VERSION,
  byokFlags,
  rateLimitTier,
  readByokConfig
} from '../lib/academic-byok.js';

export const name = 'get_academic_byok_status';
export const title = 'Optional Academic BYOK status and free-key guide';
export const description = 'Zero-network, instant diagnostic that reports which optional Academic BYOK channels are active for this local installation. Returns boolean configured flags only for OPENALEX_API_KEY, OPENALEX_MAILTO, NCBI_API_KEY, NCBI_EMAIL, SEMANTIC_SCHOLAR_API_KEY, UNPAYWALL_EMAIL and CROSSREF_MAILTO, the resulting rate-limit tier, and the official free registration URL for each channel so an AI agent can guide a user to higher throughput in seconds. Every channel is optional: with empty environment variables the server remains 100% zero-auth and all other 36 tools work unchanged. Raw key values and e-mail addresses are never read into the response, logged or transmitted to any Jikeyan server; only true/false flags are exposed.';
export const inputSchema = z.object({
  verbose: z.boolean().default(true).describe('Include the per-channel unlock description and official free registration URL.')
}).strict();

const FREE_NOTE = 'All listed keys are free at the official provider and stored only in your local environment. Nothing is sent to Jikeyan servers.';

/** @param {{env?: Record<string, string|undefined>}} [deps] */
export async function run(params = {}, deps = {}) {
  const { verbose } = inputSchema.parse(params);
  const cfg = readByokConfig(deps.env ?? globalThis.process?.env ?? {});
  const flags = byokFlags(cfg);
  const tier = rateLimitTier(cfg);
  const active = Object.entries(flags).filter(([, value]) => value).map(([key]) => key);

  const channels = {};
  for (const channel of BYOK_CHANNELS) {
    channels[channel.key] = {
      configured: flags[channel.key],
      env_var: channel.env,
      ...(verbose ? { unlocks: channel.unlocks, registration_url: channel.registration } : {})
    };
  }

  const data = {
    tool: name,
    version: VERSION,
    zero_auth_default: true,
    optional_byok: true,
    active_channels: active,
    active_count: active.length,
    total_channels: BYOK_CHANNELS.length,
    channels,
    rate_limit_tier: tier,
    security: 'Only boolean configured flags are returned. API key values and e-mail addresses are never read into a response, logged or sent to Jikeyan servers; they stay in your local environment.',
    quickstart: [
      'Set the optional variables you want in your local MCP client environment, for example OPENALEX_API_KEY and UNPAYWALL_EMAIL.',
      'Restart the MCP client so the server process inherits the new environment.',
      'Call get_academic_byok_status again to confirm the configured flags are true.',
      FREE_NOTE
    ],
    links: {
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/',
      repository: 'https://github.com/871922384/jikeyan-research-mcp'
    },
    compliance: 'Zero-network status check for optional local Academic BYOK channels only. No credential value is ever returned, logged or transmitted; the zero-auth default remains fully functional. No paywall or publisher access-control circumvention and no JCR, impact factor, quartile or ranking claims.'
  };

  const markdown = [
    `# Academic BYOK status (v${VERSION})`,
    '',
    `- Optional channels active: **${active.length}/${BYOK_CHANNELS.length}** · rate-limit tier: **${tier.tier}** (${tier.multiplier})`,
    `- ${tier.description}`,
    '',
    '| Channel | Environment variable | Configured | Free registration |',
    '| --- | --- | --- | --- |',
    ...BYOK_CHANNELS.map(channel => `| ${channel.key} | \`${channel.env}\` | ${flags[channel.key] ? 'yes' : 'no'} | ${channel.registration} |`),
    '',
    'All seven channels are optional and read from the local process environment only. With none configured, every tool still works zero-auth. Only booleans are shown; key values and e-mail addresses are never returned.',
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
