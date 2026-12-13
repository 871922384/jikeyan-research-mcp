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
  MANUSCRIPT_LIMITS,
  countText,
  manuscriptGuidanceMarkdown,
  manuscriptInputHash,
  manuscriptMissingKeyGuidance,
  normalizeManuscriptRecheck,
  redactManuscript
} from '../lib/manuscript-review.js';

export const name = 'recheck_hosted_manuscript_review';
export const title = 'Recheck a revised manuscript or delete its hosted artifact';
export const description = 'Explicit-opt-in hosted pilot: compare a revised manuscript with a parent review job, or delete the retained artifact. action: "recheck" (default) posts the parent_job_id and optional updated blocks/text to the recheck endpoint and returns which findings are resolved, partially resolved, unresolved, author-retained, undetermined or new; confirm_spend: true buys the paid targeted recheck (30% of the original order, rounded up) while omitting it keeps the free in-retention diff. action: "delete_artifact" calls DELETE /api/v1/tools/manuscript-review/artifacts/{artifact_id} so the retained manuscript and report are removed. Updated manuscript text travels only in the JSON body, never in a URL or error message. Requires JIKEYAN_TOOL_API_KEY; without the key the tool returns structured setup guidance pointing at the offline demo and the free zero-auth tools.';
export const inputSchema = z.object({
  action: z.enum(['recheck', 'delete_artifact']).default('recheck').describe('"recheck" for a revised-manuscript comparison, "delete_artifact" to remove the retained artifact.'),
  parent_job_id: z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'parent_job_id must be a plain identifier').optional().describe('Required for action "recheck": the parent job returned by run_hosted_manuscript_review.'),
  artifact_id: z.string().min(6).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'artifact_id must be a plain identifier').optional().describe('Required for action "delete_artifact": the artifact to delete. It appears only in the request path and contains no manuscript text.'),
  language: z.enum(['en', 'zh', 'mixed']).optional().describe('Language of the updated blocks, used for the local length check.'),
  blocks: z.array(z.object({
    block_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9._:-]+$/, 'block_id must be a plain identifier'),
    section: z.string().min(2).max(80),
    text: z.string().min(1).max(60000)
  }).strict()).min(1).max(400).optional().describe('Optional updated or changed blocks for the revised manuscript.'),
  confirm_spend: z.boolean().default(false).describe('false keeps the free retention-window diff; true buys the paid targeted recheck of changed findings.'),
  idempotency_key: z.string().uuid().optional().describe('Optional UUID for safe retries; a fresh one is generated automatically for a recheck.')
}).strict();

const COMPLIANCE = 'Free in-retention diffs never spend credit; a paid recheck only runs behind confirm_spend: true. Updated manuscript text stays in the JSON body, is never placed in a URL or error message, and artifact deletion removes retained copies. Findings are advisory and do not replace journal peer review.';

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = manuscriptMissingKeyGuidance(name);
    return { data, markdown: manuscriptGuidanceMarkdown(data) };
  }

  if (parsed.action === 'delete_artifact') {
    if (!parsed.artifact_id) {
      throw new Error('artifact_id_required: action "delete_artifact" needs the artifact_id returned by the quote or job; nothing was deleted and no credit was spent.');
    }
    let raw;
    try {
      raw = await fetchJson(hostedUrl(cfg, `/api/v1/tools/manuscript-review/artifacts/${encodeURIComponent(parsed.artifact_id)}`), {
        fetchImpl: deps.fetchImpl ?? globalThis.fetch,
        timeoutMs: deps.timeoutMs ?? 30000,
        method: 'DELETE',
        headers: hostedHeaders(cfg),
        allowEmpty: true
      });
    } catch (error) {
      throw new Error(redactManuscript(redactHostedSecrets(error?.message ?? String(error), cfg), []));
    }
    const artifact = normalizeManuscriptRecheck(raw);
    const data = {
      tool: name,
      hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, action: 'delete_artifact' },
      artifact_id: parsed.artifact_id,
      deleted: true,
      artifact,
      compliance: COMPLIANCE
    };
    const markdown = [
      '# Hosted manuscript-review artifact deleted',
      '',
      `- Artifact: **${parsed.artifact_id}** · status: **deleted** · no credit was spent`,
      `- Retention: the manuscript, report and derived temporary files are removed; keep your own copy if you still need it.`,
      '',
      `_${COMPLIANCE}_`
    ].join('\n');
    return { data, markdown };
  }

  if (!parsed.parent_job_id) {
    throw new Error('parent_job_id_required: action "recheck" needs the parent job id returned by run_hosted_manuscript_review; no request was sent and no credit was spent.');
  }

  let countSummary = null;
  if (parsed.blocks) {
    const counts = parsed.blocks.reduce((total, block) => {
      const partial = countText(block.text);
      return {
        english_words: total.english_words + partial.english_words,
        chinese_characters: total.chinese_characters + partial.chinese_characters
      };
    }, { english_words: 0, chinese_characters: 0 });
    if (counts.english_words > MANUSCRIPT_LIMITS.english_words || counts.chinese_characters > MANUSCRIPT_LIMITS.chinese_characters) {
      throw new Error('length_exceeded: the updated blocks exceed the pilot length limits; reduce the range instead of truncating. No request was sent and no credit was spent.');
    }
    countSummary = { ...counts, blocks: parsed.blocks.length };
  }

  const idempotencyKey = parsed.idempotency_key ?? newIdempotencyKey();
  const currentInputHash = parsed.blocks ? manuscriptInputHash(parsed.blocks, parsed.language ?? 'en') : null;
  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/manuscript-review/recheck'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 30000,
      method: 'POST',
      headers: hostedHeaders(cfg, { 'Idempotency-Key': idempotencyKey }),
      body: {
        parent_job_id: parsed.parent_job_id,
        confirm_spend: parsed.confirm_spend === true,
        ...(parsed.blocks ? { language: parsed.language ?? 'en', blocks: parsed.blocks, current_input_hash: currentInputHash } : {})
      }
    });
  } catch (error) {
    throw new Error(redactManuscript(redactHostedSecrets(error?.message ?? String(error), cfg), parsed.blocks ?? []));
  }

  const recheck = normalizeManuscriptRecheck(raw);
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, action: 'recheck' },
    idempotency_key: idempotencyKey,
    mode: parsed.confirm_spend === true ? 'paid_recheck' : 'free_retention_diff',
    confirm_spend: parsed.confirm_spend === true,
    current_input_hash: currentInputHash,
    updated_blocks: countSummary,
    recheck,
    next_step: 'Reuse the same Idempotency-Key to retry safely; findings marked resolved or partially resolved include the anchored revised paragraph.',
    compliance: COMPLIANCE
  };

  const markdown = [
    '# Hosted manuscript-review recheck',
    '',
    `- Parent job: **${parsed.parent_job_id}** · mode: **${data.mode}** · spent: ${recheck.points_spent ?? 0} points`,
    `- Recheck job: ${recheck.recheck_job_id ?? 'not returned'} · status: **${recheck.status}**`,
    countSummary ? `- Updated blocks: ${countSummary.blocks} · English words ${countSummary.english_words} · Chinese characters ${countSummary.chinese_characters}` : '- Updated blocks: none (retention-window diff only)',
    currentInputHash ? `- Current input hash: \`${currentInputHash}\`` : null,
    `- Retention until: ${recheck.retention_until ?? 'not reported'}`,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].filter(line => line !== null).join('\n');

  return { data, markdown };
}
