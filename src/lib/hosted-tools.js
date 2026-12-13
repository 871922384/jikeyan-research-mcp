/**
 * Optional Jikeyan Hosted Tool API (explicit opt-in pilot).
 *
 * The hosted channel is strictly opt-in: with JIKEYAN_TOOL_API_KEY unset the
 * server stays 100% zero-auth and every hosted tool answers with structured
 * guidance instead of crashing. The key is read from the local process
 * environment only, sent as an Authorization header (never in a URL, query
 * string or log) and never echoed back in any response or error message.
 */

/** Default hosted API origin; overridable via JIKEYAN_API_BASE_URL. */
export const DEFAULT_HOSTED_BASE_URL = 'https://api.jikeyan.cn';

export const HOSTED_KEY_ENV = 'JIKEYAN_TOOL_API_KEY';
export const HOSTED_BASE_URL_ENV = 'JIKEYAN_API_BASE_URL';

/** Zero-auth, free fallback that every user already has installed. */
export const FREE_CITATION_TOOL = 'verify_and_auto_cite';

const clean = value => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * Read the optional hosted configuration from an environment object.
 * @param {Record<string, string|undefined>} [env]
 */
export function readHostedConfig(env = globalThis.process?.env ?? {}) {
  const apiKey = clean(env?.[HOSTED_KEY_ENV]);
  const configuredBase = clean(env?.[HOSTED_BASE_URL_ENV]);
  const baseUrl = configuredBase && /^https?:\/\/[^\s]+$/i.test(configuredBase)
    ? configuredBase.replace(/\/+$/, '')
    : DEFAULT_HOSTED_BASE_URL;
  return { apiKey, baseUrl, enabled: Boolean(apiKey) };
}

/** Request headers for a hosted call; the key travels only in Authorization. */
export function hostedHeaders(cfg, extra = {}) {
  const headers = { Accept: 'application/json', ...extra };
  if (cfg?.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  return headers;
}

/** Join the configured base URL with an API path. */
export function hostedUrl(cfg, path) {
  const base = (cfg?.baseUrl ?? DEFAULT_HOSTED_BASE_URL).replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** UUID v4 for the Idempotency-Key header (Node >= 20 ships crypto.randomUUID). */
export function newIdempotencyKey() {
  return globalThis.crypto.randomUUID();
}

/**
 * Remove the hosted key (and any bearer token) from free-text before reporting.
 * @param {string} text
 * @param {{apiKey?: string|null}} [cfg]
 */
export function redactHostedSecrets(text, cfg) {
  let out = String(text ?? '');
  if (cfg?.apiKey) out = out.split(cfg.apiKey).join('[redacted]');
  return out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]');
}

const pick = (object, keys) => keys.map(key => object?.[key]).find(value => value !== undefined && value !== null);
const asNumber = value => {
  if (value === undefined || value === null || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

/** Normalize a quote response; never invent a quote identifier. */
export function normalizeQuote(raw = {}) {
  const checkable = asNumber(pick(raw, ['checkable_count', 'checkableCount']));
  const duplicates = asNumber(pick(raw, ['duplicate_count', 'duplicateCount']));
  return {
    quote_id: pick(raw, ['quote_id', 'quoteId', 'id']) ?? null,
    checkable_count: checkable,
    duplicate_count: duplicates,
    max_points: asNumber(pick(raw, ['max_points', 'maxPoints'])),
    expires_at: pick(raw, ['expires_at', 'expiresAt']) ?? null,
    dry_run: true,
    spent_points: 0,
    breakdown: raw.breakdown ?? null
  };
}

/** Normalize a job response, including progress and CSV/JSON evidence links. */
export function normalizeJob(raw = {}) {
  const progress = raw.progress ?? {};
  const completed = asNumber(pick(progress, ['completed', 'done', 'finished']));
  const total = asNumber(pick(progress, ['total', 'count']));
  return {
    job_id: pick(raw, ['job_id', 'jobId', 'id']) ?? null,
    status: typeof raw.status === 'string' ? raw.status : 'unknown',
    quote_id: pick(raw, ['quote_id', 'quoteId']) ?? null,
    submitted_at: pick(raw, ['submitted_at', 'submittedAt', 'created_at', 'createdAt']) ?? null,
    updated_at: pick(raw, ['updated_at', 'updatedAt']) ?? null,
    progress: {
      completed,
      total,
      percent: completed !== null && total ? Number(((completed / total) * 100).toFixed(1)) : null
    },
    points_spent: asNumber(pick(raw, ['points_spent', 'pointsSpent', 'spent_points', 'spentPoints'])),
    results: raw.results ?? null,
    evidence: raw.evidence ?? raw.artifacts ?? null,
    error: raw.error ?? null
  };
}

/** Normalize a credits response without echoing any key material. */
export function normalizeCredits(raw = {}) {
  const available = asNumber(pick(raw, ['available_points', 'availablePoints']));
  const frozen = asNumber(pick(raw, ['frozen_points', 'frozenPoints']));
  const total = asNumber(pick(raw, ['total_points', 'totalPoints']));
  return {
    available_points: available,
    frozen_points: frozen,
    total_points: total ?? (available !== null && frozen !== null ? available + frozen : null),
    limits: raw.limits ?? null,
    key_tier: pick(raw, ['key_tier', 'keyTier']) ?? raw.key?.tier ?? null,
    currency: 'points'
  };
}

/**
 * Structured, non-throwing guidance returned by every hosted tool when no
 * JIKEYAN_TOOL_API_KEY is configured.
 * @param {string} toolName
 */
export function missingKeyGuidance(toolName) {
  return {
    tool: toolName,
    hosted_pilot: true,
    available: false,
    status: 'hosted_key_not_configured',
    message: 'JIKEYAN_TOOL_API_KEY is not set, so the optional hosted pilot tools are inactive. No request was sent, no network call was made and no credit was spent.',
    free_alternative: {
      tool: FREE_CITATION_TOOL,
      zero_auth: true,
      cost: 'free',
      description: 'Checks claimed references against Crossref, Europe PMC and OpenAlex and proposes verified citations for short claims, with no key and no credit spend.',
      example_arguments: { mode: 'verify_citations', citations: [{ doi: '10.1136/bmj.n71' }] }
    },
    setup: {
      required_env: [HOSTED_KEY_ENV],
      optional_env: [HOSTED_BASE_URL_ENV],
      default_base_url: DEFAULT_HOSTED_BASE_URL,
      spend_guard: 'run_hosted_reference_check additionally requires a quote_id, max_points and confirm_spend: true.',
      steps: [
        `Obtain an opt-in hosted pilot key through the Jikeyan tools portal and set ${HOSTED_KEY_ENV} in your local MCP client environment.`,
        `Optionally set ${HOSTED_BASE_URL_ENV} only if you were given a non-default API origin.`,
        'Restart the MCP client so the server process inherits the new environment, then call get_hosted_tool_credits.'
      ]
    },
    security: 'The hosted key is read from the local environment only, sent as an Authorization header, and never returned, logged, embedded in a URL or echoed in an error message.',
    links: {
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    }
  };
}

/** Markdown summary for the missing-key guidance block. */
export function guidanceMarkdown(data) {
  return [
    `# ${data.tool} — hosted key not configured`,
    '',
    `- Hosted pilot tools: **inactive** · no network call · **0 points spent**`,
    `- ${data.message}`,
    '',
    `## Free zero-auth alternative: \`${data.free_alternative.tool}\``,
    data.free_alternative.description,
    '',
    '```json',
    JSON.stringify({ name: data.free_alternative.tool, arguments: data.free_alternative.example_arguments }),
    '```',
    '',
    '## Opt in to the hosted pilot',
    ...data.setup.steps.map(step => `- ${step}`),
    `- ${data.setup.spend_guard}`,
    '',
    `_${data.security}_`
  ].join('\n');
}
