import { z } from 'zod';
import { fetchJson } from '../lib/http.js';
import {
  hostedHeaders,
  hostedUrl,
  readHostedConfig,
  redactHostedSecrets
} from '../lib/hosted-tools.js';
import {
  DEMO_FINDING,
  DEMO_MANUSCRIPT,
  MANUSCRIPT_LIMITS,
  PREFLIGHT_BUNDLE,
  SINGLE_SERVICES,
  manuscriptGuidanceMarkdown,
  manuscriptInputHash,
  manuscriptMissingKeyGuidance,
  normalizeManuscriptQuote,
  redactManuscript,
  resolveServices,
  validateManuscript
} from '../lib/manuscript-review.js';

export const name = 'quote_hosted_manuscript_review';
export const title = 'Free hosted manuscript-review quote (dry run, zero points)';
export const description = 'Explicit-opt-in hosted pilot: price a manuscript review before spending anything. Validates language and length limits (6,000 English words / 10,000 Chinese characters / 30 pages), section coverage and the private-upload consent flag locally, then asks the Jikeyan Hosted Tool API quote endpoint for a quote_id and artifact_id while returning the local input_hash, per-service point allocation, max_points and expiry. Supports one service (reader 20, voice 50, reporting 70, blind_review 180) or the preflight bundle (280 points). Spends zero points. Set action: "demo" (or demo: true) for the fully offline synthetic demo-v1 manuscript and F1 example with no key and no network. Requires JIKEYAN_TOOL_API_KEY for a real quote; without it the tool returns structured setup guidance that points at the offline demo and the 37 free zero-auth tools. Manuscript text is never placed in a URL or an error message.';
export const inputSchema = z.object({
  action: z.enum(['quote', 'demo']).optional().describe('Use "demo" for the offline synthetic example; omit or use "quote" for a real hosted quote.'),
  demo: z.boolean().optional().describe('Set true for the offline synthetic demo-v1 example; needs no key and makes no network call.'),
  language: z.enum(['en', 'zh', 'mixed']).optional().describe('Manuscript language: en, zh or mixed (English words / 6,000 + Chinese characters / 10,000 must stay within 1.000).'),
  services: z.array(z.enum(['reader', 'voice', 'reporting', 'blind_review', 'preflight'])).min(1).max(5).optional().describe('Exactly one single service (reader, voice, reporting, blind_review) or exactly the preflight bundle.'),
  blocks: z.array(z.object({
    block_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9._:-]+$/, 'block_id must be a plain identifier'),
    section: z.string().min(2).max(80),
    text: z.string().min(1).max(60000)
  }).strict()).min(1).max(400).optional().describe('Manuscript blocks with stable paragraph identifiers and section labels.'),
  private_upload_consent: z.boolean().optional().describe('Must be true before any manuscript text is uploaded; no consent means no upload and no charge.'),
  artifact_pages: z.number().int().min(1).max(2000).optional().describe('Optional page count of the source artifact; scans or partial parses above 30 pages are rejected so the range can be reduced.'),
  study_type: z.string().min(2).max(80).optional().describe('Optional study type, for example observational_cohort or systematic_review.'),
  reporting_standard: z.string().min(2).max(80).optional().describe('Optional reporting standard for the reporting service, for example STROBE or PRISMA 2020.')
}).strict();

const COMPLIANCE = 'Free quote dry run only: zero points are spent, no manuscript text is placed in a URL or error message, no patient-level data is accepted and no identifier is invented. Review findings are advisory and do not replace journal peer review or author responsibility.';

/** Offline synthetic demo: no key, no network, no spend. */
export function demoOutput() {
  const inputHash = manuscriptInputHash(DEMO_MANUSCRIPT.blocks, 'en');
  const data = {
    tool: name,
    offline: true,
    demo: true,
    network_calls: 0,
    spent_points: 0,
    synthetic_manuscript: DEMO_MANUSCRIPT,
    example_finding: DEMO_FINDING,
    price_list: {
      single_services: SINGLE_SERVICES.map(service => ({ id: service.id, points: service.points })),
      bundle: { id: PREFLIGHT_BUNDLE.id, points: PREFLIGHT_BUNDLE.points, allocation: { ...PREFLIGHT_BUNDLE.allocation } }
    },
    demo_quote: {
      quote_id: null,
      artifact_id: null,
      input_hash: inputHash,
      services: SINGLE_SERVICES.map(service => service.id),
      bundle: PREFLIGHT_BUNDLE.id,
      allocation: { ...PREFLIGHT_BUNDLE.allocation },
      max_points: PREFLIGHT_BUNDLE.points,
      expires_at: null,
      dry_run: true,
      spent_points: 0
    },
    limits: { ...MANUSCRIPT_LIMITS },
    next_step: 'This demo is synthetic and cannot be run. Set JIKEYAN_TOOL_API_KEY and call quote_hosted_manuscript_review with action "quote" for a real quote_id before run_hosted_manuscript_review.',
    compliance: COMPLIANCE
  };
  const markdown = [
    '# Hosted manuscript-review — offline demo (no key, no network)',
    '',
    `- Synthetic manuscript: **${DEMO_MANUSCRIPT.id}** · ${DEMO_MANUSCRIPT.blocks.length} blocks · study type: ${DEMO_MANUSCRIPT.study_type}`,
    `- Expected finding: **${DEMO_FINDING.finding_id} · ${DEMO_FINDING.severity} · ${DEMO_FINDING.category}**`,
    `- Preflight bundle: **${PREFLIGHT_BUNDLE.points} points** (reader ${PREFLIGHT_BUNDLE.allocation.reader}, voice ${PREFLIGHT_BUNDLE.allocation.voice}, reporting ${PREFLIGHT_BUNDLE.allocation.reporting}, blind_review ${PREFLIGHT_BUNDLE.allocation.blind_review}) · spent now: **0**`,
    '',
    '## Synthetic manuscript',
    ...DEMO_MANUSCRIPT.blocks.map(block => `- \`${block.block_id}\` (${block.section}): ${block.text}`),
    '',
    '## F1 claim-strength example',
    `- Rationale: ${DEMO_FINDING.rationale}`,
    `- Suggestion: ${DEMO_FINDING.suggestion}`,
    `- Author action: ${DEMO_FINDING.author_action}`,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');
  return { data, markdown };
}

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, env?: Record<string, string|undefined>}} [deps] */
export async function run(params, deps = {}) {
  const parsed = inputSchema.parse(params);
  if (parsed.demo === true || parsed.action === 'demo') return demoOutput();

  const cfg = readHostedConfig(deps.env ?? globalThis.process?.env ?? {});
  if (!cfg.enabled) {
    const data = manuscriptMissingKeyGuidance(name);
    return { data, markdown: manuscriptGuidanceMarkdown(data) };
  }

  const resolved = resolveServices(parsed.services ?? []);
  const blocks = parsed.blocks ?? [];
  const validated = validateManuscript({
    language: parsed.language,
    blocks,
    services: resolved.services,
    artifact_pages: parsed.artifact_pages,
    private_upload_consent: parsed.private_upload_consent
  });
  const inputHash = manuscriptInputHash(blocks, parsed.language);

  let raw;
  try {
    raw = await fetchJson(hostedUrl(cfg, '/api/v1/tools/manuscript-review/quotes'), {
      fetchImpl: deps.fetchImpl ?? globalThis.fetch,
      timeoutMs: deps.timeoutMs ?? 30000,
      method: 'POST',
      headers: hostedHeaders(cfg),
      body: {
        language: parsed.language,
        services: parsed.services,
        blocks,
        private_upload_consent: true,
        input_hash: inputHash,
        ...(parsed.artifact_pages !== undefined ? { artifact_pages: parsed.artifact_pages } : {}),
        ...(parsed.study_type ? { study_type: parsed.study_type } : {}),
        ...(parsed.reporting_standard ? { reporting_standard: parsed.reporting_standard } : {})
      }
    });
  } catch (error) {
    throw new Error(redactManuscript(redactHostedSecrets(error?.message ?? String(error), cfg), blocks));
  }

  const quote = normalizeManuscriptQuote(raw, {
    input_hash: inputHash,
    services: parsed.services,
    bundle: resolved.bundle,
    allocation: resolved.allocation,
    max_points: resolved.max_points,
    coverage: validated.coverage,
    limits: validated.limits
  });
  const data = {
    tool: name,
    hosted: { pilot: true, base_url: cfg.baseUrl, key_configured: true, dry_run: true },
    quote,
    next_step: 'Call run_hosted_manuscript_review with this quote_id, a max_points value no greater than quote.max_points, private_upload_consent: true and confirm_spend: true to start the job.',
    compliance: COMPLIANCE
  };

  const markdown = [
    '# Hosted manuscript-review quote (free dry run)',
    '',
    `- Quote ID: **${quote.quote_id ?? 'not returned'}** · artifact ID: ${quote.artifact_id ?? 'not returned'}`,
    `- Input hash: \`${quote.input_hash}\``,
    `- Services: ${quote.services.join(' + ')}${quote.bundle ? ` (${quote.bundle} bundle)` : ''} · allocation: ${Object.entries(quote.allocation ?? {}).map(([id, points]) => `${id} ${points}`).join(', ')}`,
    `- Maximum points this job could spend: **${quote.max_points ?? 'unknown'}** · spent now: **0**`,
    `- Coverage: ${quote.coverage.complete ? 'complete' : 'incomplete'} (${quote.coverage.sections.join(', ') || 'none'}) · English words ${quote.coverage.english_words} · Chinese characters ${quote.coverage.chinese_characters}`,
    `- Expires at: ${quote.expires_at ?? 'not returned'}`,
    '',
    `_${data.next_step}_`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
