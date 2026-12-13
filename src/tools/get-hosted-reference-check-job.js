import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  guidanceMarkdown,
  hostedHeaders,
  hostedUrl,
  missingKeyGuidance,
  normalizeJob,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';

export const name = 'get_hosted_reference_check_job';
export const title = 'Free hosted reference-check job progress and evidence';
export const description = 'Explicit-opt-in hosted pilot: free read of a reference-check job started by run_hosted_reference_check. Returns the job status, numeric progress (completed, total, percent), points spent so far, the per-reference results and whatever CSV/JSON evidence links the hosted API has produced. Reading a job never spends credit. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance and the free zero-auth verify_and_auto_cite alternative instead of failing.';
export const inputSchema = z.object({
  job_id: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'job_id must be a plain identifier').describe('Job identifier returned by run_hosted_reference_check.')
}).strict();

const COMPLIANCE = 'Free read-only job polling: no credit is spent, no identifier is invented and no paywall or publisher access-control circumvention occurs. Evidence links are returned exactly as supplied by the hosted API and must be re-checked in the target journal format.';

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
    raw = await fetchJson(hostedUrl(cfg, `/api/v1/tools/jobs/${encodeURIComponent(parsed.job_id)}`), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 20000,
      headers: hostedHeaders(cfg)
    });
  } catch (error) {
    throw new Error(redactHostedSecrets(error?.message ?? String(error), cfg));
  }

  const job = normalizeJob(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, read_only: true },
    job,
    compliance: COMPLIANCE
  };

  const progress = job.progress.percent === null
    ? `${job.progress.completed ?? '?'} / ${job.progress.total ?? '?'}`
    : `${job.progress.completed}/${job.progress.total} (${job.progress.percent}%)`;
  const evidence = job.evidence
    ? Object.entries(job.evidence)
        .filter(([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        .map(([key, value]) => `- ${key}: ${value}`)
    : [];

  const markdown = [
    `# Hosted reference-check job ${job.job_id ?? parsed.job_id}`,
    '',
    `- Status: **${job.status}** · progress: **${progress}**`,
    `- Points spent: ${job.points_spent ?? 0} · submitted: ${job.submitted_at ?? 'unknown'} · updated: ${job.updated_at ?? 'unknown'}`,
    job.error ? `- Upstream error: ${job.error}` : null,
    evidence.length ? '\n## Evidence\n' : null,
    ...(evidence.length ? evidence : []),
    evidence.length ? '' : null,
    `_${COMPLIANCE}_`
  ].filter(line => line !== null).join('\n');

  return { data, markdown };
}
