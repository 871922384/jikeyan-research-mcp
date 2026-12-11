import { formatIcsDate, formatIcsStamp, formatFloatingDateTime, formatIsoDate, addDays, parseIsoDate } from './dates.js';

/** RFC 5545 text escaping. */
export function escapeText(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** RFC 5545 content-line folding at 75 octets (UTF-8 safe). */
export function foldLine(line) {
  const chars = [...line];
  const lines = [];
  let current = '';
  let bytes = 0;
  let limit = 73; // first line; continuation lines add a leading space (1 octet)
  for (const ch of chars) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > limit) {
      lines.push(current);
      current = '';
      bytes = 0;
      limit = 74;
    }
    current += ch;
    bytes += size;
  }
  lines.push(current);
  return lines.map((l, i) => (i === 0 ? l : ` ${l}`)).join('\r\n');
}

/**
 * Build an RFC 5545 VCALENDAR text for a shift schedule.
 * @param {object} opts
 * @param {string} opts.calendarName
 * @param {Array<{date:string, code:string, name:string, start:string|null, end:string|null, overnight:boolean, hours:number}>} opts.entries
 * @param {number} [opts.generatedAt] UTC timestamp for DTSTAMP
 */
export function buildShiftCalendar({ calendarName, entries, generatedAt = Date.now() }) {
  const stamp = formatIcsStamp(generatedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//jikeyan-research-mcp//Shift Cycle Generator//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`
  ];

  for (const entry of entries) {
    const dateTs = parseIsoDate(entry.date);
    const endCalendarDate = addDays(dateTs, entry.overnight ? 2 : 1);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${entry.date}-${entry.code}@jikeyan-research-mcp.local`,
      `DTSTAMP:${stamp}`,
      `SUMMARY:${escapeText(entry.name)}`
    );
    if (entry.start && entry.end) {
      lines.push(`DTSTART:${formatFloatingDateTime(entry.date, entry.start)}`);
      const endDate = entry.overnight ? formatIsoDate(addDays(dateTs, 1)) : entry.date;
      lines.push(`DTEND:${formatFloatingDateTime(endDate, entry.end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(dateTs)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDate(endCalendarDate)}`);
    }
    lines.push(
      `DESCRIPTION:${escapeText(`Shift code ${entry.code}; nominal ${entry.hours} h (scheduling estimate, not payroll)`)}`,
      `CATEGORIES:${escapeText(entry.hours > 0 ? 'SHIFT-WORK' : 'REST-DAY')}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** Structural check of the generated .ics text. */
export function validateIcs(text) {
  if (!text.endsWith('\r\n')) throw new Error('ICS must use CRLF line endings with a trailing CRLF');
  const lines = text.split('\r\n');
  if (lines.some(l => l.includes('\n'))) throw new Error('ICS contains a bare LF line ending');
  if (lines[0] !== 'BEGIN:VCALENDAR' || lines.at(-2) !== 'END:VCALENDAR') {
    throw new Error('ICS must be wrapped in VCALENDAR');
  }
  for (const line of lines) {
    if (Buffer.byteLength(line, 'utf8') > 75) throw new Error('ICS content line exceeds 75 octets');
  }
  const begins = lines.filter(l => l === 'BEGIN:VEVENT').length;
  const ends = lines.filter(l => l === 'END:VEVENT').length;
  if (begins !== ends) throw new Error('Unbalanced VEVENT blocks');
  return { event_count: begins, crlf: true, folded: true };
}
