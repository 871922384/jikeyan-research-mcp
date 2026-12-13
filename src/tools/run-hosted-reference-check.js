import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  guidanceMarkdown,
  hostedHeaders,
  hostedUrl,
  missingKeyGuidance,
  newIdempotencyKey,
  normalizeJob,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';

export const name = 'run_hosted_reference_check';
export const title = 'Start a hosted reference-check job (explicit spend gate)';
export const description = 'Explicit-opt-in hosted pilot: start a reference-check job that spends prepaid points, guarded by a mandatory spend gate. Requires the quote_id and a max_points ceiling from quote_hosted_reference_check plus confirm_spend: true, so a model can never spend credit by accident or by re-using a stale argument set. A UUID Idempotency-Key is supplied automatically (and echoed for safe retries), so repeating the same call cannot double-charge. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance and the free zero-auth verify_and_auto_cite alternative instead of failing.';
export const inputSchema = z.object({
  quote_id: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'quote_id must be a plain identifier').describe('quote_id returned by quote_hosted_reference_check.'),
  max_points: z.number().int().positive().max(100000).describe('Hard ceiling on points this job may spend; must not exceed the quoted maximum.'),
  confirm_spend: z.literal(true).describe('Must be exactly true. This is the explicit safety gate against accidental credit spend.'),
  idempotency_key: z.string().uuid().optional().describe('Optional UUID for safe retries; a fresh one is generated automatically when omitted.')
}).strict();

const COMPLIANCE = 'Spends prepaid pilot credit only, under an explicit quote and a caller-supplied point ceiling. The automatic Idempotency-Key makes retries safe. No patient data is accepted, no identifier is invented and no paywall or publisher access-control circumvention occurs.';

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = missingKeyGuidance(name);
    return { data, markdown: guidanceMarkdown(data) };
  }

  const idempotencyKey = parsed.idempotency_key ?? newIdempotencyKey();
  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/reference-check/jobs'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 30000,
      method: 'POST',
      headers: hostedHeaders(cfg, { 'Idempotency-Key': idempotencyKey }),
      body: {
        quote_id: parsed.quote_id,
        max_points: parsed.max_points,
        confirm_spend: true
      }
    });
  } catch (error) {
    throw new Error(redactHostedSecrets(error?.message ?? String(error), cfg));
  }

  const job = normalizeJob(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, spend_gate: true },
    idempotency_key: idempotencyKey,
    max_points_authorized: parsed.max_points,
    job,
    next_step: 'Poll get_hosted_reference_check_job with this job_id; that read is free and returns CSV/JSON evidence when the job completes.',
    compliance: COMPLIANCE
  };

  const markdown = [
    '# Hosted reference-check job submitted',
    '',
    `- Job ID: **${job.job_id ?? 'not returned'}** · status: **${job.status}**`,
    `- Quote: ${job.quote_id ?? parsed.quote_id} · authorised ceiling: **${parsed.max_points}** points · spent so far: ${job.points_spent ?? 0}`,
    `- Idempotency-Key: \`${idempotencyKey}\``,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
