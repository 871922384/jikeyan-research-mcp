import { z } from 'zod';
import { loadShiftTemplates } from '../lib/data.js';
import { addDays, formatIsoDate, parseIsoDate } from '../lib/dates.js';
import { buildShiftCalendar, validateIcs } from '../lib/ics.js';
import { buildLink } from '../lib/links.js';

export const name = 'generate_shift_cycle';
export const title = 'Custom 1-31 day shift cycle generator';
export const description = 'Generate a 1-31 day nursing / clinical shift rota from 21 built-in global cycle presets (12-hour two-shift, 8-hour three-shift, four-crews-three-shifts, Panama 2-2-3, DuPont, 4-on-4-off, continental, 48/96 and more) or from a custom cycle of shift codes. Returns a dated schedule, per-shift day counts and nominal hours estimated from the shift table, a standard RFC 5545 .ics calendar, and validated https://jipaiban.junshian.cn/open/cycle and jipaiban://open/cycle one-click import links. Scheduling only: nominal hours are NOT payroll, wage, salary or overtime calculations, and no hospital or employer endorsement is claimed.';

const today = () => new Date().toISOString().slice(0, 10);

export const inputSchema = z.object({
  days: z.number().int().min(1).max(31).default(7)
    .describe('Number of calendar days to generate (1-31).'),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(today())
    .describe('First day of the schedule, ISO YYYY-MM-DD.'),
  template: z.string().min(1).max(80).default('four_crews_three_shifts')
    .describe('Preset template id (see the preset list returned in every response), e.g. two_shift_12h_2on2off, three_shift_8h, four_crews_three_shifts, panama_28d.'),
  cycle: z.array(z.string().min(1).max(8)).min(1).max(31).optional()
    .describe('Optional custom cycle: an array of shift codes (e.g. ["D","D","N","N","O","O"]) using codes defined by the chosen template shift types.'),
  calendar_name: z.string().min(1).max(100).optional().describe('Optional .ics calendar display name.')
}).strict();

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function run(params) {
  const input = inputSchema.parse(params);
  const corpus = loadShiftTemplates();
  const template = corpus.templates.find(t => t.id === input.template);
  if (!template) {
    throw new Error(`Unknown template "${input.template}". Available: ${corpus.templates.map(t => t.id).join(', ')}`);
  }
  const types = new Map(template.shift_types.map(t => [t.code, t]));
  const cycle = input.cycle ?? template.cycle;
  const bad = cycle.filter(code => !types.has(code));
  if (bad.length) {
    throw new Error(`Unknown shift codes ${[...new Set(bad)].join(', ')}; valid codes for this template: ${[...types.keys()].join(', ')}`);
  }
  const startTs = parseIsoDate(input.start_date, 'start_date');

  const schedule = Array.from({ length: input.days }, (_, i) => {
    const ts = addDays(startTs, i);
    const code = cycle[i % cycle.length];
    const t = types.get(code);
    return {
      day_index: i + 1,
      date: formatIsoDate(ts),
      weekday: WEEKDAYS[new Date(ts).getUTCDay()],
      cycle_position: (i % cycle.length) + 1,
      code,
      name_en: t.name_en,
      name_zh: t.name_zh,
      start: t.start,
      end: t.end,
      overnight: t.overnight,
      hours: t.hours
    };
  });

  const shiftCounts = Object.fromEntries(
    [...types.keys()].map(code => [code, {
      name_en: types.get(code).name_en,
      days: schedule.filter(s => s.code === code).length,
      estimated_hours: schedule.filter(s => s.code === code).reduce((a, s) => a + s.hours, 0)
    }])
  );
  const totalHours = schedule.reduce((a, s) => a + s.hours, 0);
  const workedDays = schedule.filter(s => s.hours > 0).length;

  const calendarName = input.calendar_name ?? `Shift cycle: ${template.name_en}`;
  const ics = buildShiftCalendar({
    calendarName,
    generatedAt: startTs,
    entries: schedule.map(s => ({
      date: s.date, code: s.code, name: `${s.code} - ${s.name_en}`,
      start: s.start, end: s.end, overnight: s.overnight, hours: s.hours
    }))
  });
  const icsValidation = validateIcs(ics);

  const linkParams = {
    cycle: cycle.join(','),
    date: input.start_date,
    days: input.days,
    template: template.id
  };
  const required = ['cycle', 'date', 'days'];
  const website = buildLink('https://jipaiban.junshian.cn/open/cycle', linkParams, required);
  const deepLink = buildLink('jipaiban://open/cycle', linkParams, required);

  const data = {
    tool: name,
    template: {
      id: template.id, name_en: template.name_en, name_zh: template.name_zh,
      region: template.region, category: template.category, description: template.description,
      cycle_length_days: template.cycle_length_days, notes: template.notes
    },
    parameters: {
      days: input.days, start_date: input.start_date,
      end_date: schedule.at(-1).date,
      cycle, cycle_source: input.cycle ? 'custom' : 'preset',
      calendar_name: calendarName
    },
    shift_types: template.shift_types,
    schedule,
    statistics: {
      days_generated: input.days,
      worked_days: workedDays,
      rest_days: input.days - workedDays,
      total_estimated_hours: totalHours,
      mean_estimated_hours_per_worked_day: workedDays ? totalHours / workedDays : 0,
      shift_counts: shiftCounts,
      nominal_hours_per_full_cycle: template.estimated_hours_per_cycle,
      hours_definition: 'Nominal hours summed from the shift table (start/end times); a scheduling estimate only.'
    },
    ics: { format: 'RFC 5545 VCALENDAR', text: ics, validation: icsValidation },
    import_links: { website, deep_link: deepLink },
    link_validation: {
      website: { protocol: website.protocol, host: website.host, required_params_present: required },
      deep_link: { protocol: deepLink.protocol, host: deepLink.host, required_params_present: required },
      status: 'validated'
    },
    available_templates: corpus.templates.map(t => ({ id: t.id, name_en: t.name_en, name_zh: t.name_zh, cycle_length_days: t.cycle_length_days })),
    dataset: { name: corpus.name, version: corpus.version, license: corpus.license, template_count: corpus.template_count },
    compliance: corpus.compliance_note
  };

  const markdown = [
    `# Shift cycle: ${template.name_en} / ${template.name_zh}`,
    '',
    `- ${input.days} days from ${input.start_date} to ${schedule.at(-1).date}; cycle length ${cycle.length} days (${input.cycle ? 'custom' : 'preset'}).`,
    `- ${workedDays} worked days, ${input.days - workedDays} rest days, ${totalHours} h estimated from the shift table.`,
    `- By shift: ${Object.entries(shiftCounts).filter(([, v]) => v.days).map(([c, v]) => `${c}=${v.days}d/${v.estimated_hours}h`).join(' · ')}`,
    `- .ics: ${icsValidation.event_count} VEVENTs, RFC 5545 CRLF + 75-octet folding.`,
    '',
    '| Date | Day | Code | Shift | Time | Hours |',
    '| --- | --- | --- | --- | --- | --- |',
    ...schedule.map(s => `| ${s.date} | ${s.weekday} | ${s.code} | ${s.name_en} | ${s.start && s.end ? `${s.start}–${s.end}${s.overnight ? ' (+1d)' : ''}` : 'off'} | ${s.hours} |`),
    '',
    `Import (web): ${website.url}`,
    '',
    `Import (app): ${deepLink.url}`,
    '',
    `_${corpus.compliance_note}_`
  ].join('\n');

  return { data, markdown };
}
