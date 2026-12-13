import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  guidanceMarkdown,
  hostedHeaders,
  hostedUrl,
  missingKeyGuidance,
  normalizeQuote,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';

export const name = 'quote_hosted_reference_check';
export const title = 'Free hosted reference-check quote (dry run, zero credits)';
export const description = 'Explicit-opt-in hosted pilot: price a batch of claimed references before spending anything. Sends the citations to the Jikeyan Hosted Tool API quote endpoint, which returns a quote_id, how many references are checkable, how many are duplicates, the maximum points the job could spend and the quote expiry, all as a free dry run that consumes zero credits. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance and the free zero-auth verify_and_auto_cite alternative instead of failing. No credit is ever spent by this tool.';
export const inputSchema = z.object({
  citations: z.array(z.object({
    doi: z.string().min(3).max(300).optional(),
    pmid: z.string().min(1).max(20).optional(),
    title: z.string().min(3).max(500).optional(),
    year: z.number().int().min(1800).max(2100).optional()
  }).strict()).min(1).max(50).describe('Claimed references to price: each needs at least one of doi, pmid or title.')
}).strict();

const COMPLIANCE = 'Free quote dry run only: no credit is spent, no identifier is invented and no paywall or publisher access-control circumvention occurs. The final reference list must still be checked in the target journal format.';

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = missingKeyGuidance(name);
    return { data, markdown: guidanceMarkdown(data) };
  }

  for (let index = 0; index < parsed.citations.length; index++) {
    const item = parsed.citations[index];
    if (!item.doi && !item.pmid && !item.title) {
      throw new Error(`Citation #${index + 1} needs at least one of doi, pmid or title`);
    }
  }

  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/reference-check/quotes'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 20000,
      method: 'POST',
      headers: hostedHeaders(cfg),
      body: { citations: parsed.citations }
    });
  } catch (error) {
    throw new Error(redactHostedSecrets(error?.message ?? String(error), cfg));
  }

  const quote = normalizeQuote(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, dry_run: true },
    citations_submitted: parsed.citations.length,
    quote,
    next_step: 'Call run_hosted_reference_check with this quote_id, a max_points value no greater than quote.max_points and confirm_spend: true to start the job.',
    compliance: COMPLIANCE
  };

  const markdown = [
    '# Hosted reference-check quote (free dry run)',
    '',
    `- Quote ID: **${quote.quote_id ?? 'not returned'}**`,
    `- Checkable references: **${quote.checkable_count ?? 'unknown'}** · duplicates: ${quote.duplicate_count ?? 'unknown'}`,
    `- Maximum points this job could spend: **${quote.max_points ?? 'unknown'}** · spent now: **0**`,
    `- Expires at: ${quote.expires_at ?? 'not returned'}`,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
