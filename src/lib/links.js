/**
 * Build a link with percent-encoded query parameters and verify it is a
 * syntactically valid URL containing the required parameters.
 * @param {string} base absolute URL (https: or a custom app scheme)
 * @param {Record<string, string|number|undefined|null>} params
 * @param {string[]} [required] parameter names that must be present
 */
export function buildLink(base, params = {}, required = []) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return validateLink(url.toString(), url.protocol, required);
}

/**
 * @param {string} href
 * @param {string} expectedProtocol e.g. 'https:' or 'jikeyan:'
 * @param {string[]} required
 * @returns {{valid: true, url: string, protocol: string, host: string, params: Record<string,string>}}
 */
export function validateLink(href, expectedProtocol, required = []) {
  let url;
  try {
    url = new URL(href);
  } catch {
    throw new Error(`Invalid link: ${href}`);
  }
  if (url.protocol !== expectedProtocol) {
    throw new Error(`Unexpected protocol ${url.protocol} (expected ${expectedProtocol})`);
  }
  const missing = required.filter(key => !url.searchParams.has(key));
  if (missing.length) throw new Error(`Link missing required parameters: ${missing.join(', ')}`);
  return {
    valid: true,
    url: url.toString(),
    protocol: url.protocol,
    host: url.host,
    params: Object.fromEntries(url.searchParams.entries())
  };
}
