import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  hostedHeaders,
  hostedUrl,
  newIdempotencyKey,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';
import {
  manuscriptGuidanceMarkdown,
  manuscriptMissingKeyGuidance,
  normalizeManuscriptJob,
  redactManuscript
} from '../lib/manuscript-review.js';

export const name = 'run_hosted_manuscript_review';
export const title = 'Start a hosted manuscript-review job (explicit consent and spend gates)';
export const description = 'Explicit-opt-in hosted pilot: start a manuscript-review job that spends prepaid points. The call is sealed behind four hard gates evaluated before any network request: an explicit quote_id, a caller-supplied max_points ceiling, private_upload_consent: true and confirm_spend: true. A UUID Idempotency-Key is generated automatically and echoed for safe retries, so repeating the same call cannot double-charge. The manuscript is referenced by quote_id/artifact_id and is not retransmitted or placed in a URL. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance pointing at the offline demo and the free zero-auth tools instead of failing.';
export const inputSchema = z.object({
  quote_id: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'quote_id must be a plain identifier').describe('quote_id returned by quote_hosted_manuscript_review.'),
  max_points: z.number().int().positive().max(100000).describe('Hard ceiling on points this job may spend; must not exceed the quoted maximum.'),
  private_upload_consent: z.literal(true).describe('Must be exactly true: explicit consent for the already-quoted manuscript text to be processed by the hosted service.'),
  confirm_spend: z.literal(true).describe('Must be exactly true. This is the explicit safety gate against accidental credit spend.'),
  artifact_id: z.string().min(6).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'artifact_id must be a plain identifier').optional().describe('Optional artifact_id returned by the quote, sent only in the JSON body.'),
  input_hash: z.string().regex(/^[0-9a-f]{64}$/i, 'input_hash must be a SHA-256 hex digest').optional().describe('Optional input_hash returned by the quote, so the server can reject a changed manuscript.'),
  idempotency_key: z.string().uuid().optional().describe('Optional UUID for safe retries; a fresh one is generated automatically when omitted.')
}).strict();

const COMPLIANCE = 'Spends prepaid pilot credit only, under an explicit quote, caller-supplied point ceiling, private-upload consent and confirm_spend gate. The automatic Idempotency-Key makes retries safe. Manuscript text stays in the JSON body and is never placed in a URL or error message. No patient-level data is accepted and review findings do not replace journal peer review.';

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = manuscriptMissingKeyGuidance(name);
    return { data, markdown: manuscriptGuidanceMarkdown(data) };
  }

  const idempotencyKey = parsed.idempotency_key ?? newIdempotencyKey();
  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/manuscript-review/jobs'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 30000,
      method: 'POST',
      headers: hostedHeaders(cfg, { 'Idempotency-Key': idempotencyKey }),
      body: {
        quote_id: parsed.quote_id,
        max_points: parsed.max_points,
        private_upload_consent: true,
        confirm_spend: true,
        ...(parsed.artifact_id ? { artifact_id: parsed.artifact_id } : {}),
        ...(parsed.input_hash ? { input_hash: parsed.input_hash } : {})
      }
    });
  } catch (error) {
    throw new Error(redactManuscript(redactHostedSecrets(error?.message ?? String(error), cfg), []));
  }

  const job = normalizeManuscriptJob(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, spend_gate: true, consent_gate: true },
    idempotency_key: idempotencyKey,
    max_points_authorized: parsed.max_points,
    job,
    next_step: 'Reuse the same Idempotency-Key to retry safely, or call recheck_hosted_manuscript_review with the parent job id after the manuscript is revised.',
    compliance: COMPLIANCE
  };

  const markdown = [
    '# Hosted manuscript-review job submitted',
    '',
    `- Job ID: **${job.job_id ?? 'not returned'}** · status: **${job.status}**`,
    `- Quote: ${job.quote_id ?? parsed.quote_id} · authorised ceiling: **${parsed.max_points}** points · spent so far: ${job.points_spent ?? 0}`,
    `- Artifact: ${job.artifact_id ?? parsed.artifact_id ?? 'not returned'} · retention until: ${job.retention_until ?? 'not reported'}`,
    `- Idempotency-Key: \`${idempotencyKey}\``,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
