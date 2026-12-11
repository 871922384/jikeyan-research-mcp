import { z } from 'zod';
import { loadPublicHolidays2027, loadShiftTemplates } from '../lib/data.js';
import { addDays, formatFloatingDateTime, formatIcsDate, formatIsoDate, formatIcsStamp, parseIsoDate } from '../lib/dates.js';
import { escapeText, foldLine, validateIcs } from '../lib/ics.js';
import { buildLink } from '../lib/links.js';

export const name = 'get_2027_holiday_shift_calendar';
export const title = '2027 public holidays overlaid on a shift cycle';

export const description = 'Overlay all 2027 statutory public holidays for 12 countries (China, United States, United Kingdom, Japan, Germany, France, Spain, South Korea, Brazil, Canada, Australia, Singapore) on a real 1-31 day shift pattern, using one of 21 bundled cycle templates or a custom pattern. Returns every 2027 holiday with weekday, shift code, nominal hours and whether it falls on a day shift, night shift or rest day, plus overlap counts by month and for the whole year. Also emits a complete RFC 5545 .ics calendar with all 365 shift VEVENTs and holiday VEVENTs, a page deep link at https://jipaiban.junshian.cn/calendars-2027/country/<country>/ and a jipaiban://open/cycle app link. Scheduling and leave-planning reference only: NOT payroll, wage, overtime or salary calculation, and no government, hospital or employer endorsement.';

export const COMPLIANCE = 'Scheduling and leave-planning reference only. Holiday dates are public reference values: China adjustments follow the State Council announcement and other countries follow local official publications. Nominal shift hours are scheduling estimates. No payroll, wage, overtime or salary calculation and no government, hospital or employer endorsement.';

const YEAR = 2027;
const corpus = loadPublicHolidays2027();
const templates = loadShiftTemplates();
const COUNTRY_SLUGS = corpus.countries.map(c => c.slug);
const COUNTRY_BY_SLUG = new Map(corpus.countries.map(c => [c.slug, c]));

const CUSTOM_SHIFT_TYPES = {
  D: { code: 'D', name_en: 'Day shift (12 h)', name_zh: '白班（12小时）', start: '07:00', end: '19:00', hours: 12, overnight: false },
  N: { code: 'N', name_en: 'Night shift (12 h)', name_zh: '夜班（12小时）', start: '19:00', end: '07:00', hours: 12, overnight: true },
  E: { code: 'E', name_en: 'Evening shift (8 h)', name_zh: '小夜班（8小时）', start: '15:00', end: '23:00', hours: 8, overnight: false },
  M: { code: 'M', name_en: 'Morning shift (8 h)', name_zh: '早班（8小时）', start: '07:00', end: '15:00', hours: 8, overnight: false },
  O: { code: 'O', name_en: 'Off / rest day', name_zh: '休息／休班', start: null, end: null, hours: 0, overnight: false }
};

export const inputSchema = z.object({
  country: z.enum(COUNTRY_SLUGS)
    .describe('One of the 12 dataset country slugs: china, usa, uk, japan, germany, france, spain, south-korea, brazil, canada, australia, singapore.'),
  template_slug: z.string().trim().min(1).max(80).default('two_shift_12h_2on2off')
    .describe('Cycle template id from the bundled 21-template dataset; hyphenated aliases such as two-shift-12h-2on2off are accepted.'),
  pattern: z.array(z.enum(Object.keys(CUSTOM_SHIFT_TYPES))).min(1).max(31).optional()
    .describe('Optional custom cycle of 1-31 shift codes (D day 12 h, N night 12 h, E evening 8 h, M morning 8 h, O rest). Overrides template_slug when supplied.'),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2027-01-01')
    .describe('Cycle anchor date in ISO YYYY-MM-DD; the 2027 calendar grid is phase-aligned to this date.')
}).strict();

const normalizeTemplateId = value => String(value).trim().toLowerCase().replace(/-/g, '_');

function resolveTemplate(slug) {
  const needle = normalizeTemplateId(slug);
  return templates.templates.find(t => normalizeTemplateId(t.id) === needle);
}

const shiftOnDate = (cycle, startTs, dateTs) => {
  const diffDays = Math.round((dateTs - startTs) / 86400000);
  const index = ((diffDays % cycle.length) + cycle.length) % cycle.length;
  return cycle[index];
};

const classifyShift = shift => {
  if (shift.hours === 0) return 'rest_day';
  if (shift.overnight || shift.code === 'N') return 'night_shift';
  return 'day_shift';
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function buildCalendar({ calendarName, country, schedule, holidays, generatedAt }) {
  const stamp = formatIcsStamp(generatedAt);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//jikeyan-research-mcp//2027 Holiday Shift Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`
  ];

  for (const holiday of holidays) {
    const ts = parseIsoDate(holiday.date);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${holiday.date}-holiday-${country.slug}@jikeyan-research-mcp.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${formatIcsDate(ts)}`,
      `DTEND;VALUE=DATE:${formatIcsDate(addDays(ts, 1))}`,
      `SUMMARY:${escapeText(`Holiday: ${holiday.en} (${holiday.local})`)}`,
      `DESCRIPTION:${escapeText(`${holiday.en} / ${holiday.local} — public holiday reference date; verify with the local official announcement.`)}`,
      'CATEGORIES:PUBLIC-HOLIDAY',
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }

  for (const day of schedule) {
    const ts = parseIsoDate(day.date);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${day.date}-${day.code}@jikeyan-research-mcp.local`,
      `DTSTAMP:${stamp}`,
      `SUMMARY:${escapeText(`${day.code} - ${day.name_en}`)}`
    );
    if (day.start && day.end) {
      lines.push(`DTSTART:${formatFloatingDateTime(day.date, day.start)}`);
      const endDate = day.overnight ? formatIsoDate(addDays(ts, 1)) : day.date;
      lines.push(`DTEND:${formatFloatingDateTime(endDate, day.end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(ts)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDate(addDays(ts, 1))}`);
    }
    lines.push(
      `DESCRIPTION:${escapeText(`Shift code ${day.code}; nominal ${day.hours} h (scheduling estimate)`)}`,
      `CATEGORIES:${escapeText(day.hours > 0 ? 'SHIFT-WORK' : 'REST-DAY')}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

export function run(params = {}) {
  const input = inputSchema.parse(params);
  const country = COUNTRY_BY_SLUG.get(input.country);
  if (!country) throw new Error(`Unknown country "${input.country}"`);

  const template = resolveTemplate(input.template_slug);
  let cycle;
  let shiftTypes;
  let templateMeta;

  if (input.pattern) {
    cycle = input.pattern;
    shiftTypes = input.pattern.map(code => CUSTOM_SHIFT_TYPES[code]);
    templateMeta = {
      id: 'custom_pattern',
      name_en: `Custom ${cycle.length}-day pattern`,
      name_zh: `自定义 ${cycle.length} 天周期`,
      cycle_length_days: cycle.length
    };
  } else {
    if (!template) {
      throw new Error(`Unknown template_slug "${input.template_slug}". Available: ${templates.templates.map(t => t.id).join(', ')}`);
    }
    cycle = template.cycle;
    shiftTypes = template.shift_types;
    templateMeta = {
      id: template.id,
      name_en: template.name_en,
      name_zh: template.name_zh,
      cycle_length_days: template.cycle_length_days
    };
  }

  const startTs = parseIsoDate(input.start_date, 'start_date');
  const yearStart = Date.UTC(YEAR, 0, 1);
  const yearEnd = Date.UTC(YEAR, 11, 31);
  const totalDays = Math.round((yearEnd - yearStart) / 86400000) + 1;

  const schedule = Array.from({ length: totalDays }, (_, index) => {
    const ts = yearStart + index * 86400000;
    const code = shiftOnDate(cycle, startTs, ts);
    const shift = shiftTypes.find(s => s.code === code);
    return {
      date: formatIsoDate(ts),
      weekday: WEEKDAYS[new Date(ts).getUTCDay()],
      month: new Date(ts).getUTCMonth() + 1,
      code,
      name_en: shift.name_en,
      name_zh: shift.name_zh,
      start: shift.start,
      end: shift.end,
      overnight: shift.overnight,
      hours: shift.hours
    };
  });

  const scheduleByDate = new Map(schedule.map(day => [day.date, day]));
  const holidays = country.holidays.map(holiday => {
    const day = scheduleByDate.get(holiday.date);
    const placement = classifyShift(day);
    return {
      date: holiday.date,
      weekday: day.weekday,
      local: holiday.local,
      en: holiday.en,
      shift_code: day.code,
      shift_name_en: day.name_en,
      hours: day.hours,
      placement
    };
  });

  const placementCounts = { day_shift: 0, night_shift: 0, rest_day: 0 };
  for (const holiday of holidays) placementCounts[holiday.placement] += 1;

  const overlap = {
    total_holidays: holidays.length,
    on_day_shift: placementCounts.day_shift,
    on_night_shift: placementCounts.night_shift,
    on_rest_day: placementCounts.rest_day,
    worked_holidays: placementCounts.day_shift + placementCounts.night_shift,
    rest_holidays: placementCounts.rest_day,
    worked_holiday_rate: holidays.length
      ? Number(((placementCounts.day_shift + placementCounts.night_shift) / holidays.length).toFixed(4))
      : 0
  };

  const workedDays = schedule.filter(day => day.hours > 0).length;
  const totalHours = schedule.reduce((sum, day) => sum + day.hours, 0);

  const months = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const days = schedule.filter(day => day.month === month);
    const monthHolidays = holidays.filter(holiday => Number(holiday.date.slice(5, 7)) === month);
    return {
      month,
      days: days.length,
      worked_days: days.filter(day => day.hours > 0).length,
      rest_days: days.filter(day => day.hours === 0).length,
      nominal_hours: days.reduce((sum, day) => sum + day.hours, 0),
      holidays: monthHolidays.length,
      holidays_on_worked_days: monthHolidays.filter(holiday => holiday.placement !== 'rest_day').length
    };
  });

  const calendarName = `${YEAR} ${country.name_en} public holidays + ${templateMeta.name_en}`;
  const ics = buildCalendar({
    calendarName,
    country,
    schedule,
    holidays,
    generatedAt: yearStart
  });
  const icsValidation = validateIcs(ics);

  const linkParams = {
    cycle: cycle.join(','),
    date: input.start_date,
    days: totalDays,
    template: templateMeta.id,
    country: country.slug
  };
  const required = ['cycle', 'date', 'days'];
  const website = buildLink(`https://jipaiban.junshian.cn/calendars-2027/country/${country.slug}/`);
  const deepLink = buildLink('jipaiban://open/cycle', linkParams, required);

  const data = {
    tool: name,
    year: YEAR,
    country: {
      slug: country.slug,
      name_en: country.name_en,
      name_zh: country.name_zh,
      name_local: country.name_local,
      timezone: country.timezone,
      note: country.note,
      holiday_count: holidays.length
    },
    pattern: {
      source: input.pattern ? 'custom' : 'template',
      template: templateMeta,
      cycle,
      cycle_length_days: cycle.length,
      start_date: input.start_date,
      shift_types: shiftTypes.map(shift => ({
        code: shift.code,
        name_en: shift.name_en,
        name_zh: shift.name_zh,
        start: shift.start,
        end: shift.end,
        hours: shift.hours,
        overnight: shift.overnight
      }))
    },
    holidays,
    overlap,
    year_statistics: {
      days: schedule.length,
      worked_days: workedDays,
      rest_days: schedule.length - workedDays,
      total_nominal_hours: totalHours,
      hours_definition: 'Nominal hours summed from the shift table; a scheduling estimate only.'
    },
    months,
    ics: {
      format: 'RFC 5545 VCALENDAR',
      text: ics,
      validation: icsValidation,
      shift_events: schedule.length,
      holiday_events: holidays.length
    },
    links: {
      website: website.url,
      deep_link: deepLink.url,
      app_scheme: 'jipaiban:',
      website_path: `/calendars-2027/country/${country.slug}/`
    },
    link_validation: {
      website: { protocol: website.protocol, host: website.host },
      deep_link: { protocol: deepLink.protocol, host: deepLink.host, required_params_present: required },
      status: 'validated'
    },
    dataset: {
      name: corpus.name,
      version: corpus.version,
      license: corpus.license,
      country_count: corpus.country_count,
      holiday_count: corpus.holiday_count
    },
    compliance: COMPLIANCE
  };

  const markdown = [
    `# ${YEAR} ${country.name_en} holidays x ${templateMeta.name_en}`,
    '',
    `- ${country.name_zh} · ${holidays.length} public holidays · cycle ${cycle.length} days from ${input.start_date}.`,
    `- Overlap: ${overlap.on_day_shift} on day shift, ${overlap.on_night_shift} on night shift, ${overlap.on_rest_day} on rest days.`,
    `- Year: ${workedDays} worked days, ${schedule.length - workedDays} rest days, ${totalHours} nominal hours (scheduling estimate).`,
    `- .ics: ${icsValidation.event_count} VEVENTs (${holidays.length} holidays + ${schedule.length} shift days), RFC 5545 CRLF + 75-octet folding.`,
    '',
    '| Date | Weekday | Holiday | Shift | Hours | Placement |',
    '| --- | --- | --- | --- | --- | --- |',
    ...holidays.map(h => `| ${h.date} | ${h.weekday} | ${h.en} (${h.local}) | ${h.shift_code} | ${h.hours} | ${h.placement} |`),
    '',
    '| Month | Days | Worked | Rest | Nominal hours | Holidays | Holiday workdays |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...months.map(m => `| ${m.month} | ${m.days} | ${m.worked_days} | ${m.rest_days} | ${m.nominal_hours} | ${m.holidays} | ${m.holidays_on_worked_days} |`),
    '',
    `Web: ${website.url}`,
    '',
    `App: ${deepLink.url}`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
