import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  guidanceMarkdown,
  hostedHeaders,
  hostedUrl,
  missingKeyGuidance,
  normalizeCredits,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';

export const name = 'get_hosted_tool_credits';
export const title = 'Free hosted tool credit balance and key limits';
export const description = 'Explicit-opt-in hosted pilot: free read of the prepaid point balance and key limits for the configured hosted tool key. Returns available points, frozen points, the total, the per-key limits reported by the API and the key tier, so an agent can check the budget before running a reference check. Reading the balance never spends credit and no key value is ever returned. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance and the free zero-auth verify_and_auto_cite alternative instead of failing.';
export const inputSchema = z.object({
  verbose: z.boolean().default(true).describe('Include per-limit detail and the free zero-auth alternative hint in the Markdown summary.')
}).strict();

const COMPLIANCE = 'Free read-only balance check: no credit is spent, no key value is returned and no paywall or publisher access-control circumvention occurs. Point values are reported exactly as supplied by the hosted API.';

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = missingKeyGuidance(name);
    return { data, markdown: guidanceMarkdown(data) };
  }

  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/credits'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 15000,
      headers: hostedHeaders(cfg)
    });
  } catch (error) {
    throw new Error(redactHostedSecrets(error?.message ?? String(error), cfg));
  }

  const credits = normalizeCredits(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, read_only: true },
    credits,
    compliance: COMPLIANCE
  };

  const limitLines = parsed.verbose && credits.limits && typeof credits.limits === 'object'
    ? Object.entries(credits.limits)
        .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
        .map(([key, value]) => `- ${key}: ${value}`)
    : [];

  const markdown = [
    '# Hosted tool credit balance',
    '',
    `- Available: **${credits.available_points ?? 'unknown'}** points · frozen: ${credits.frozen_points ?? 'unknown'} · total: ${credits.total_points ?? 'unknown'}`,
    `- Key tier: ${credits.key_tier ?? 'not reported'}`,
    limitLines.length ? '\n## Limits\n' : null,
    ...(limitLines.length ? limitLines : []),
    limitLines.length ? '' : null,
    parsed.verbose ? '- Next step: call quote_hosted_reference_check for a free quote before run_hosted_reference_check spends any points.' : null,
    '',
    `_${COMPLIANCE}_`
  ].filter(line => line !== null).join('\n');

  return { data, markdown };
}
