/**
 * Optional Jikeyan Hosted Manuscript-Review pilot (explicit opt-in).
 *
 * Everything here is local and deterministic: pricing, length and coverage
 * validation and the synthetic offline demo never need a key or a network call.
 * Manuscript text is only ever placed in a JSON request body, never in a URL,
 * query string, log line or error message.
 */

import { createHash } from 'node:crypto';
import {
  DEFAULT_HOSTED_BASE_URL,
  HOSTED_BASE_URL_ENV,
  HOSTED_KEY_ENV
} from './hosted-tools.js';

export const MANUSCRIPT_LIMITS = Object.freeze({
  english_words: 6000,
  chinese_characters: 10000,
  artifact_pages: 30,
  reviewer_families_for_blind_review: 2
});

export const SINGLE_SERVICES = Object.freeze([
  Object.freeze({ id: 'reader', points: 20, required_sections: Object.freeze(['abstract']) }),
  Object.freeze({ id: 'voice', points: 50, required_sections: Object.freeze([]) }),
  Object.freeze({ id: 'reporting', points: 70, required_sections: Object.freeze(['methods', 'results']) }),
  Object.freeze({ id: 'blind_review', points: 180, required_sections: Object.freeze(['abstract', 'methods', 'results', 'discussion']) })
]);

export const PREFLIGHT_BUNDLE = Object.freeze({
  id: 'preflight',
  points: 280,
  allocation: Object.freeze({ reader: 18, voice: 44, reporting: 60, blind_review: 158 })
});

export const SERVICE_IDS = Object.freeze([...SINGLE_SERVICES.map(service => service.id), PREFLIGHT_BUNDLE.id]);

export const DEMO_MANUSCRIPT = Object.freeze({
  id: 'demo-v1',
  producer_family: null,
  study_type: 'observational_cohort',
  blocks: Object.freeze([
    Object.freeze({ block_id: 'a1', section: 'Abstract', text: 'Exposure X reduced the event rate.' }),
    Object.freeze({ block_id: 'm1', section: 'Methods', text: 'We conducted a retrospective cohort study.' }),
    Object.freeze({ block_id: 'r1', section: 'Results', text: 'There were 12 events among 100 exposed participants and 18 among 100 unexposed participants.' }),
    Object.freeze({ block_id: 'd1', section: 'Discussion', text: 'It is worth noting that exposure X prevented these events.' })
  ])
});

export const DEMO_FINDING = Object.freeze({
  service_id: 'blind_review',
  finding_id: 'F1',
  severity: 'major',
  category: 'claim_strength',
  anchors: Object.freeze([
    Object.freeze({ block_id: 'a1', quote: 'Exposure X reduced the event rate.' }),
    Object.freeze({ block_id: 'm1', quote: 'We conducted a retrospective cohort study.' }),
    Object.freeze({ block_id: 'd1', quote: 'It is worth noting that exposure X prevented these events.' })
  ]),
  rationale: '给定段落仅描述回顾性分组和事件数，未提供因果识别依据。摘要和讨论使用了因果措辞。',
  suggestion: '将两处结论限定为观察到的组间差异，保留原始分母和事件数。',
  author_action: '请确认是否另有预先指定的因果分析。',
  status: 'open'
});

/** Structured error carrying a stable machine-readable code. */
export class ManuscriptReviewError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ManuscriptReviewError';
    this.code = code;
  }
}

const clean = value => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** Classify a free-text section label in English or Chinese. */
export function sectionKey(section) {
  const text = String(section ?? '').trim().toLowerCase();
  if (/abstract|摘要|概要/.test(text)) return 'abstract';
  if (/method|方法/.test(text)) return 'methods';
  if (/result|结果/.test(text)) return 'results';
  if (/discussion|讨论/.test(text)) return 'discussion';
  if (/introduction|background|引言|背景/.test(text)) return 'introduction';
  if (/conclusion|结论/.test(text)) return 'conclusion';
  if (/reference|参考文献/.test(text)) return 'references';
  return 'other';
}

/** Count English word tokens and CJK characters in a block. */
export function countText(text) {
  const raw = String(text ?? '');
  return {
    english_words: (raw.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).length,
    chinese_characters: (raw.match(/[\u4e00-\u9fff]/g) ?? []).length
  };
}

/** Summarise which required sections the submitted blocks actually cover. */
export function analyzeCoverage(blocks = []) {
  const present = new Set();
  const counts = { english_words: 0, chinese_characters: 0, blocks: blocks.length };
  for (const block of blocks) {
    present.add(sectionKey(block?.section));
    const partial = countText(block?.text);
    counts.english_words += partial.english_words;
    counts.chinese_characters += partial.chinese_characters;
  }
  return {
    sections: [...present].filter(key => key !== 'other'),
    present,
    counts
  };
}

/** Deterministic SHA-256 over the manuscript's block structure and text. */
export function manuscriptInputHash(blocks = [], language = 'en') {
  const hash = createHash('sha256');
  hash.update(`manuscript-review-v1\n${language}\n`);
  for (const block of blocks) {
    hash.update(`${block?.block_id ?? ''}\u0000${block?.section ?? ''}\u0000${block?.text ?? ''}\n`);
  }
  return hash.digest('hex');
}

/**
 * Resolve a single service or the preflight bundle into its local price and
 * allocation. Rejects mixed, duplicate or unknown selections.
 */
export function resolveServices(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new ManuscriptReviewError('invalid_services', 'services must contain exactly one of reader, voice, reporting, blind_review or the preflight bundle.');
  }
  const unique = new Set(ids);
  if (unique.size !== ids.length) {
    throw new ManuscriptReviewError('invalid_services', 'services must not repeat a service id.');
  }
  if (ids.length === 1) {
    if (ids[0] === PREFLIGHT_BUNDLE.id) {
      const services = SINGLE_SERVICES.map(service => service.id);
      return {
        services,
        bundle: PREFLIGHT_BUNDLE.id,
        allocation: { ...PREFLIGHT_BUNDLE.allocation },
        max_points: PREFLIGHT_BUNDLE.points
      };
    }
    const single = SINGLE_SERVICES.find(service => service.id === ids[0]);
    if (single) {
      return {
        services: [single.id],
        bundle: null,
        allocation: { [single.id]: single.points },
        max_points: single.points
      };
    }
  }
  throw new ManuscriptReviewError(
    'invalid_services',
    `services must be exactly one of ${SINGLE_SERVICES.map(service => service.id).join(', ')} or the single preflight bundle; nothing is uploaded or charged when the selection is invalid.`
  );
}

/** Required section coverage for the selected services. */
export function requiredSections(serviceIds) {
  if (serviceIds.includes(PREFLIGHT_BUNDLE.id) || serviceIds.length > 1) {
    const union = new Set();
    for (const service of SINGLE_SERVICES) for (const key of service.required_sections) union.add(key);
    return [...union];
  }
  const single = SINGLE_SERVICES.find(service => service.id === serviceIds[0]);
  return single ? [...single.required_sections] : [];
}

/**
 * Validate language, length, coverage and consent locally before any upload.
 * Never throws an error containing manuscript text.
 */
export function validateManuscript({ language, blocks, services, artifact_pages: artifactPages, private_upload_consent: consent }) {
  if (consent !== true) {
    throw new ManuscriptReviewError(
      'consent_required',
      'consent_required: private_upload_consent must be true because manuscript text would leave this machine; nothing was uploaded and no credit was spent.'
    );
  }
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new ManuscriptReviewError('blocks_required', 'blocks_required: blocks must contain at least one manuscript block; nothing was uploaded and no credit was spent.');
  }
  if (!['en', 'zh', 'mixed'].includes(language)) {
    throw new ManuscriptReviewError('unsupported_language', 'unsupported_language: language must be en, zh or mixed; unsupported languages are rejected before any charge.');
  }
  if (artifactPages !== undefined && artifactPages !== null && artifactPages > MANUSCRIPT_LIMITS.artifact_pages) {
    throw new ManuscriptReviewError('length_exceeded', `length_exceeded: ${artifactPages} pages exceeds the ${MANUSCRIPT_LIMITS.artifact_pages}-page pilot limit. Reduce the range instead of truncating; nothing was uploaded and no credit was spent.`);
  }

  const coverage = analyzeCoverage(blocks);
  const { english_words: enWords, chinese_characters: zhChars } = coverage.counts;

  if (language === 'en' && enWords > MANUSCRIPT_LIMITS.english_words) {
    throw new ManuscriptReviewError('length_exceeded', `length_exceeded: ${enWords} English words exceeds the ${MANUSCRIPT_LIMITS.english_words}-word pilot limit; nothing was uploaded and no credit was spent.`);
  }
  if (language === 'zh' && zhChars > MANUSCRIPT_LIMITS.chinese_characters) {
    throw new ManuscriptReviewError('length_exceeded', `length_exceeded: ${zhChars} Chinese characters exceeds the ${MANUSCRIPT_LIMITS.chinese_characters}-character pilot limit; nothing was uploaded and no credit was spent.`);
  }
  if (language === 'mixed') {
    if (enWords > MANUSCRIPT_LIMITS.english_words || zhChars > MANUSCRIPT_LIMITS.chinese_characters) {
      throw new ManuscriptReviewError('length_exceeded', `length_exceeded: mixed-language manuscripts must stay within ${MANUSCRIPT_LIMITS.english_words} English words and ${MANUSCRIPT_LIMITS.chinese_characters} Chinese characters; nothing was uploaded and no credit was spent.`);
    }
    const share = enWords / MANUSCRIPT_LIMITS.english_words + zhChars / MANUSCRIPT_LIMITS.chinese_characters;
    if (share > 1) {
      throw new ManuscriptReviewError('length_exceeded', `length_exceeded: mixed-language length share ${share.toFixed(3)} exceeds 1.000 (English words / ${MANUSCRIPT_LIMITS.english_words} + Chinese characters / ${MANUSCRIPT_LIMITS.chinese_characters}); nothing was uploaded and no credit was spent.`);
    }
  }

  const required = requiredSections(services);
  const missing = required.filter(key => !coverage.present.has(key));
  if (missing.length > 0) {
    throw new ManuscriptReviewError(
      'coverage_incomplete',
      `coverage_incomplete: missing required section(s): ${missing.join(', ')}. Add the section or choose a service that does not need it; nothing was uploaded and no credit was spent.`
    );
  }

  return {
    coverage: {
      sections: coverage.sections,
      required,
      missing,
      complete: true,
      english_words: enWords,
      chinese_characters: zhChars,
      blocks: blocks.length
    },
    limits: { ...MANUSCRIPT_LIMITS }
  };
}

/** Remove any submitted manuscript text from a message before reporting it. */
export function redactManuscript(text, blocks = []) {
  let out = String(text ?? '');
  for (const block of blocks ?? []) {
    const body = clean(block?.text);
    if (body && body.length >= 12) out = out.split(body).join('[manuscript redacted]');
  }
  return out;
}

const pick = (object, keys) => keys.map(key => object?.[key]).find(value => value !== undefined && value !== null);
const asNumber = value => {
  if (value === undefined || value === null || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

/** Normalize a quote response, keeping local price and hash authoritative. */
export function normalizeManuscriptQuote(raw = {}, local = {}) {
  return {
    quote_id: pick(raw, ['quote_id', 'quoteId', 'id']) ?? null,
    artifact_id: pick(raw, ['artifact_id', 'artifactId']) ?? null,
    input_hash: local.input_hash ?? null,
    services: local.services ?? [],
    bundle: local.bundle ?? null,
    allocation: local.allocation ?? null,
    max_points: local.max_points ?? null,
    expires_at: pick(raw, ['expires_at', 'expiresAt']) ?? null,
    coverage: local.coverage ?? null,
    limits: local.limits ?? null,
    dry_run: true,
    spent_points: 0
  };
}

/** Normalize a manuscript-review job response without inventing values. */
export function normalizeManuscriptJob(raw = {}) {
  return {
    job_id: pick(raw, ['job_id', 'jobId', 'id']) ?? null,
    status: typeof raw.status === 'string' ? raw.status : 'unknown',
    quote_id: pick(raw, ['quote_id', 'quoteId']) ?? null,
    artifact_id: pick(raw, ['artifact_id', 'artifactId']) ?? null,
    max_points: asNumber(pick(raw, ['max_points', 'maxPoints'])),
    points_spent: asNumber(pick(raw, ['points_spent', 'pointsSpent', 'spent_points', 'spentPoints'])),
    retention_until: pick(raw, ['retention_until', 'retentionUntil']) ?? null,
    coverage: raw.coverage ?? null,
    findings: raw.findings ?? null,
    report: raw.report ?? null,
    deliverables: raw.deliverables ?? null,
    held: asNumber(raw.held),
    captured: asNumber(raw.captured),
    released: asNumber(raw.released),
    evidence: raw.evidence ?? raw.artifacts ?? null,
    error: raw.error ?? null
  };
}

/** Normalize a recheck or artifact-deletion response. */
export function normalizeManuscriptRecheck(raw = {}) {
  return {
    parent_job_id: pick(raw, ['parent_job_id', 'parentJobId']) ?? null,
    recheck_job_id: pick(raw, ['recheck_job_id', 'job_id', 'jobId', 'id']) ?? null,
    status: typeof raw.status === 'string' ? raw.status : 'unknown',
    previous_input_hash: pick(raw, ['previous_input_hash', 'previousInputHash']) ?? null,
    current_input_hash: pick(raw, ['current_input_hash', 'currentInputHash']) ?? null,
    scope_change: raw.scope_change ?? raw.scopeChange ?? null,
    findings: raw.findings ?? null,
    report: raw.report ?? null,
    retention_until: pick(raw, ['retention_until', 'retentionUntil']) ?? null,
    points_spent: asNumber(pick(raw, ['points_spent', 'pointsSpent', 'spent_points', 'spentPoints'])),
    deleted: raw.deleted ?? null,
    artifact_id: pick(raw, ['artifact_id', 'artifactId']) ?? null,
    error: raw.error ?? null
  };
}

/**
 * Structured guidance for the manuscript-review tools when no hosted key is
 * configured. The offline demo stays available and all zero-auth tools remain
 * free, so this is guidance rather than a failure.
 */
export function manuscriptMissingKeyGuidance(toolName) {
  return {
    tool: toolName,
    hosted_pilot: true,
    available: false,
    status: 'hosted_key_not_configured',
    message: 'JIKEYAN_TOOL_API_KEY is not set, so the hosted manuscript-review pilot is inactive. No request was sent, no manuscript text was uploaded and no credit was spent.',
    offline_demo: {
      tool: 'quote_hosted_manuscript_review',
      arguments: { action: 'demo' },
      cost: 'free',
      requires_key: false,
      network: 'none',
      description: 'Returns the synthetic demo-v1 manuscript and the F1 claim-strength finding example entirely offline.'
    },
    free_zero_auth: {
      tool_count: 37,
      cost: 'free',
      description: 'All 37 zero-auth tools, including the free verify_and_auto_cite citation checker and the local statistical engines, keep working without any key or credit.'
    },
    setup: {
      required_env: [HOSTED_KEY_ENV],
      optional_env: [HOSTED_BASE_URL_ENV],
      default_base_url: DEFAULT_HOSTED_BASE_URL,
      spend_guard: 'run_hosted_manuscript_review requires a quote_id, max_points, private_upload_consent: true and confirm_spend: true.',
      consent_guard: 'quote_hosted_manuscript_review already requires private_upload_consent: true before any manuscript text is uploaded.',
      steps: [
        `Obtain an opt-in hosted pilot key through the Jikeyan tools portal and set ${HOSTED_KEY_ENV} in your local MCP client environment.`,
        'Call quote_hosted_manuscript_review with action "demo" first: it needs no key and no network.',
        'Restart the MCP client so the server process inherits the new environment before requesting a real quote.'
      ]
    },
    security: 'Manuscript text is never placed in a URL, query string, log line or error message. The hosted key is read from the local environment only, sent as an Authorization header and never returned or echoed.',
    links: {
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    }
  };
}

/** Markdown summary for the manuscript missing-key guidance block. */
export function manuscriptGuidanceMarkdown(data) {
  return [
    `# ${data.tool} — hosted key not configured`,
    '',
    '- Hosted manuscript-review pilot: **inactive** · no network call · no manuscript upload · **0 points spent**',
    `- ${data.message}`,
    '',
    '## Offline free demo (no key, no network)',
    '```json',
    JSON.stringify({ name: data.offline_demo.tool, arguments: data.offline_demo.arguments }),
    '```',
    data.offline_demo.description,
    '',
    `## Zero-auth tools stay free`,
    data.free_zero_auth.description,
    '',
    '## Opt in to the hosted pilot',
    ...data.setup.steps.map(step => `- ${step}`),
    `- ${data.setup.spend_guard}`,
    '',
    `_${data.security}_`
  ].join('\n');
}
