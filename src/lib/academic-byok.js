/**
 * Optional Academic BYOK (bring-your-own-key) configuration.
 *
 * Every channel here is strictly optional: with an empty environment the
 * server stays 100% zero-auth and behaves exactly as in v2.0.0. Keys and
 * e-mail addresses are read from the local process environment only; they are
 * never persisted, logged, echoed or returned by any tool.
 */

/** Public polite-pool fallback used when no OpenAlex mailto is configured. */
export const DEFAULT_POLITE_MAILTO = 'rex@jikeyan.cn';

export const VERSION = '2.3.0';

export const BYOK_CHANNELS = [
  {
    key: 'openalex_key',
    env: 'OPENALEX_API_KEY',
    unlocks: 'Higher OpenAlex request throughput (sent as api_key=... on OpenAlex calls).',
    registration: 'https://openalex.org/settings/api'
  },
  {
    key: 'openalex_mailto',
    env: 'OPENALEX_MAILTO',
    unlocks: 'Identifies your OpenAlex polite-pool traffic (sent as mailto=...).',
    registration: 'https://openalex.org/settings/api'
  },
  {
    key: 'ncbi_key',
    env: 'NCBI_API_KEY',
    unlocks: 'Raises the NCBI E-utilities limit from 3 to 10 requests per second.',
    registration: 'https://www.ncbi.nlm.nih.gov/account/settings/'
  },
  {
    key: 'ncbi_email',
    env: 'NCBI_EMAIL',
    unlocks: 'Supplies the NCBI contact e-mail alongside the API key.',
    registration: 'https://www.ncbi.nlm.nih.gov/account/settings/'
  },
  {
    key: 'semantic_scholar_key',
    env: 'SEMANTIC_SCHOLAR_API_KEY',
    unlocks: 'Adds the Semantic Scholar Graph API source (TLDR summaries and citation counts) with x-api-key.',
    registration: 'https://www.semanticscholar.org/product/api#api-key-form'
  },
  {
    key: 'unpaywall_email',
    env: 'UNPAYWALL_EMAIL',
    unlocks: 'Enables Unpaywall v2 legal open-access PDF and landing-page resolution for DOIs.',
    registration: 'https://unpaywall.org/products/api'
  },
  {
    key: 'crossref_mailto',
    env: 'CROSSREF_MAILTO',
    unlocks: 'Upgrades the Crossref User-Agent to the polite pool (mailto:...) with faster service.',
    registration: 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/'
  }
];

const clean = value => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * Read the optional Academic BYOK channels from an environment object.
 * @param {Record<string, string|undefined>} [env]
 */
export function readByokConfig(env = globalThis.process?.env ?? {}) {
  return {
    openalexApiKey: clean(env?.OPENALEX_API_KEY),
    openalexMailto: clean(env?.OPENALEX_MAILTO),
    ncbiApiKey: clean(env?.NCBI_API_KEY),
    ncbiEmail: clean(env?.NCBI_EMAIL),
    semanticScholarApiKey: clean(env?.SEMANTIC_SCHOLAR_API_KEY),
    unpaywallEmail: clean(env?.UNPAYWALL_EMAIL),
    crossrefMailto: clean(env?.CROSSREF_MAILTO)
  };
}

/** Boolean-only view of the configuration. Values are deliberately dropped. */
export function byokFlags(cfg) {
  return {
    openalex_key: Boolean(cfg.openalexApiKey),
    openalex_mailto: Boolean(cfg.openalexMailto),
    ncbi_key: Boolean(cfg.ncbiApiKey),
    ncbi_email: Boolean(cfg.ncbiEmail),
    semantic_scholar_key: Boolean(cfg.semanticScholarApiKey),
    unpaywall_email: Boolean(cfg.unpaywallEmail),
    crossref_mailto: Boolean(cfg.crossrefMailto)
  };
}

/** Describe the active throughput tier without exposing any secret value. */
export function rateLimitTier(cfg) {
  const hasKeyed = Boolean(cfg.openalexApiKey || cfg.ncbiApiKey || cfg.semanticScholarApiKey);
  const hasPolite = Boolean(cfg.openalexMailto || cfg.crossrefMailto || cfg.unpaywallEmail || cfg.ncbiEmail);
  if (hasKeyed) {
    return {
      tier: 'byok_enhanced',
      description: 'Optional free academic keys detected: higher upstream throughput, Semantic Scholar TLDR/citation enrichment and Unpaywall legal OA resolution are active where configured.',
      multiplier: 'up to 10x'
    };
  }
  if (hasPolite) {
    return {
      tier: 'polite_pool',
      description: 'Contact e-mail configured: requests are polite-pool tagged where supported, with modestly faster service but no keyed throughput.',
      multiplier: 'modest'
    };
  }
  return {
    tier: 'zero_auth',
    description: 'Zero-auth defaults: shared public API limits with graceful degradation. Every tool still works with no configuration.',
    multiplier: '1x'
  };
}

/** Append or replace a query parameter without re-encoding the rest of the URL. */
export function setQueryParam(url, name, value) {
  if (value === null || value === undefined || value === '') return String(url);
  const str = String(url);
  const hashAt = str.indexOf('#');
  const base = hashAt >= 0 ? str.slice(0, hashAt) : str;
  const hash = hashAt >= 0 ? str.slice(hashAt) : '';
  const pair = `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`;
  const pattern = new RegExp(`([?&])${encodeURIComponent(name)}=[^&]*`);
  if (pattern.test(base)) return base.replace(pattern, `$1${pair}`) + hash;
  return `${base}${base.includes('?') ? '&' : '?'}${pair}${hash}`;
}

/** Build an OpenAlex request URL carrying the optional key and polite mailto. */
export function openAlexUrl(url, cfg) {
  let out = setQueryParam(url, 'mailto', cfg?.openalexMailto ?? DEFAULT_POLITE_MAILTO);
  if (cfg?.openalexApiKey) out = setQueryParam(out, 'api_key', cfg.openalexApiKey);
  return out;
}

/** Build an NCBI E-utilities request URL with the optional key and e-mail. */
export function ncbiUrl(url, cfg) {
  let out = String(url);
  if (cfg?.ncbiApiKey) out = setQueryParam(out, 'api_key', cfg.ncbiApiKey);
  if (cfg?.ncbiEmail) out = setQueryParam(out, 'email', cfg.ncbiEmail);
  return out;
}

/** Crossref headers: the polite pool User-Agent appears only when configured. */
export function crossrefHeaders(cfg) {
  return cfg?.crossrefMailto
    ? { 'User-Agent': `JikeyanResearchMCP/2.3.0 (mailto:${cfg.crossrefMailto})` }
    : {};
}

/** Semantic Scholar headers; the key travels in x-api-key, never in the URL. */
export function semanticScholarHeaders(cfg) {
  return cfg?.semanticScholarApiKey ? { 'x-api-key': cfg.semanticScholarApiKey } : {};
}

/** Unpaywall v2 URL for a DOI; requires a contact e-mail. */
export function unpaywallUrl(doi, cfg) {
  if (!cfg?.unpaywallEmail || !doi) return null;
  return `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(cfg.unpaywallEmail)}`;
}

const SECRET_PARAMS = /^(api_key|apikey|key|email|mailto|token)$/i;

/** Redact credential-bearing query parameters from a URL before reporting it. */
export function redactUrl(url) {
  try {
    const parsed = new URL(String(url));
    for (const key of [...parsed.searchParams.keys()]) {
      if (SECRET_PARAMS.test(key)) parsed.searchParams.set(key, 'REDACTED');
    }
    return parsed.toString();
  } catch {
    return String(url);
  }
}

/** Replace every configured secret or address in a free-text message. */
export function redactSecrets(text, cfg) {
  let out = String(text ?? '');
  const secrets = [
    cfg?.openalexApiKey,
    cfg?.openalexMailto,
    cfg?.ncbiApiKey,
    cfg?.ncbiEmail,
    cfg?.semanticScholarApiKey,
    cfg?.unpaywallEmail,
    cfg?.crossrefMailto
  ].filter(Boolean);
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join('[redacted]');
  }
  return out;
}

/** Compact, boolean-only BYOK block embedded in network tool responses. */
export function byokSummary(cfg) {
  const flags = byokFlags(cfg);
  return {
    channels: flags,
    active_count: Object.values(flags).filter(Boolean).length,
    tier: rateLimitTier(cfg).tier,
    note: 'Optional BYOK channels only. Values are read from local environment variables and never returned, logged or transmitted to Jikeyan servers.'
  };
}
