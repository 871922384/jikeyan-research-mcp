const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a strict YYYY-MM-DD calendar date into a UTC timestamp. */
export function parseIsoDate(value, field = 'date') {
  const m = ISO_DATE.exec(String(value ?? ''));
  if (!m) throw new Error(`${field} must be an ISO calendar date in YYYY-MM-DD format`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const ts = Date.UTC(year, month - 1, day);
  const d = new Date(ts);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new Error(`${field} is not a real calendar date: ${value}`);
  }
  return ts;
}

/** Add calendar days to a UTC timestamp (no local-time/DST drift). */
export const addDays = (ts, days) => ts + days * 86400000;

/** Format a UTC timestamp as YYYY-MM-DD. */
export function formatIsoDate(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Format a UTC timestamp as an RFC 5545 basic DATE stamp. */
export const formatIcsDate = ts => formatIsoDate(ts).replaceAll('-', '');

/** Format a UTC timestamp as an RFC 5545 UTC DATE-TIME stamp. */
export const formatIcsStamp = ts => new Date(ts).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/** Combine a YYYY-MM-DD date and HH:MM clock into an RFC 5545 floating DATE-TIME. */
export function formatFloatingDateTime(date, time) {
  return `${formatIcsDate(parseIsoDate(date))}T${String(time).replace(':', '')}00`;
}
