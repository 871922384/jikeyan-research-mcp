const USER_AGENT = 'jikeyan-research-mcp/1.0 (open-source MCP metadata lookup)';

/**
 * Fetch JSON from a public, no-auth academic API or the optional hosted tool API.
 * The fetch implementation is injectable so that unit tests never need network.
 * @param {string} url
 * @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, headers?: Record<string,string>, method?: string, body?: unknown, allowEmpty?: boolean}} [opts]
 */
export async function fetchJson(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000, headers = {}, method = 'GET', body, allowEmpty = false } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation available');
  const init = {
    method,
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs)
  };
  if (body !== undefined) {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetchImpl(url, init);
  if (!response || !response.ok) {
    throw new Error(`HTTP ${response?.status ?? 'no response'} from ${new URL(url).host}`);
  }
  if (allowEmpty && response.status === 204) return {};
  return response.json();
}

/**
 * Fetch plain text (XML, CSV, ...) from a public, no-auth API.
 * The fetch implementation is injectable so that unit tests never need network.
 * @param {string} url
 * @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number, headers?: Record<string,string>}} [opts]
 */
export async function fetchText(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000, headers = {} } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation available');
  const response = await fetchImpl(url, {
    headers: { Accept: 'application/xml, text/xml, text/plain, */*', 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response || !response.ok) {
    throw new Error(`HTTP ${response?.status ?? 'no response'} from ${new URL(url).host}`);
  }
  return response.text();
}

/** Join non-empty author parts into a display name. */
export const authorName = a => [a?.family ?? a?.familyName ?? a?.lastName, a?.given ?? a?.givenName ?? a?.firstName]
  .filter(Boolean).join(' ');
