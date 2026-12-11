import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson } from './helpers.js';
import * as holidayTool from '../../src/tools/get-2027-holiday-shift-calendar.js';
import { loadPublicHolidays2027 } from '../../src/lib/data.js';
import { validateIcs } from '../../src/lib/ics.js';

const RED_LINE = /算薪|工资|加班费|三倍工资|payroll calculation|wage calculation/;

const EXPECTED = {
  china: 7, usa: 11, uk: 8, japan: 17, germany: 9, france: 11,
  spain: 10, 'south-korea': 21, brazil: 12, canada: 10, australia: 13, singapore: 12
};

const SPOT_CHECKS = {
  china: ['2027-02-06', 'Spring Festival (Chinese New Year)'],
  usa: ['2027-07-05', 'Independence Day (observed)'],
  uk: ['2027-12-27', 'Christmas Day (substitute day)'],
  japan: ['2027-08-11', 'Mountain Day'],
  germany: ['2027-10-03', 'German Unity Day'],
  france: ['2027-07-14', 'Bastille Day'],
  spain: ['2027-10-12', 'National Day of Spain'],
  'south-korea': ['2027-09-15', 'Chuseok'],
  brazil: ['2027-02-09', 'Carnival Tuesday'],
  canada: ['2027-07-01', 'Canada Day'],
  australia: ['2027-01-26', 'Australia Day'],
  singapore: ['2027-08-09', 'National Day']
};

test('2027 holiday dataset: exactly 12 countries, 141 holidays, valid ISO dates', () => {
  const corpus = loadPublicHolidays2027();
  const raw = readJson('datasets/public-holidays-2027-12countries.json');
  assert.equal(raw.license, 'CC-BY-4.0');
  assert.equal(corpus.country_count, 12);
  assert.equal(corpus.countries.length, 12);
  assert.equal(corpus.holiday_count, 141);
  assert.deepEqual(Object.fromEntries(corpus.countries.map(c => [c.slug, c.holidays.length])), EXPECTED);
  for (const country of corpus.countries) {
    assert.ok(country.name_en && country.name_zh && country.timezone, country.slug);
    assert.equal(new Set(country.holidays.map(h => h.date)).size, country.holidays.length, country.slug);
    for (const holiday of country.holidays) {
      assert.match(holiday.date, /^2027-\d{2}-\d{2}$/);
      assert.ok(holiday.local && holiday.en, `${country.slug}/${holiday.date}`);
    }
  }
});

test('get_2027_holiday_shift_calendar: all 12 countries return accurate holiday dates', () => {
  for (const [slug, [date, name]] of Object.entries(SPOT_CHECKS)) {
    const { data } = holidayTool.run({ country: slug });
    assert.equal(data.country.slug, slug);
    assert.equal(data.overlap.total_holidays, EXPECTED[slug], slug);
    const hit = data.holidays.find(h => h.date === date);
    assert.ok(hit, `${slug} missing ${date}`);
    assert.equal(hit.en, name, `${slug} ${date}`);
    assert.match(hit.weekday, /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/);
    assert.ok(['day_shift', 'night_shift', 'rest_day'].includes(hit.placement), hit.date);
  }
});

test('get_2027_holiday_shift_calendar: overlap statistics are internally consistent', () => {
  const { data } = holidayTool.run({ country: 'china', template_slug: 'two-shift-12h-2on2off' });
  assert.equal(data.overlap.total_holidays, 7);
  assert.equal(data.overlap.on_day_shift, 3);
  assert.equal(data.overlap.on_night_shift, 2);
  assert.equal(data.overlap.on_rest_day, 2);
  assert.equal(data.overlap.worked_holidays, 5);
  assert.equal(data.overlap.rest_holidays, 2);
  assert.equal(data.overlap.worked_holiday_rate, 0.7143);
  assert.equal(
    data.overlap.on_day_shift + data.overlap.on_night_shift + data.overlap.on_rest_day,
    data.overlap.total_holidays
  );
  const monthHolidays = data.months.reduce((sum, month) => sum + month.holidays, 0);
  assert.equal(monthHolidays, 7);
  assert.equal(data.year_statistics.days, 365);
  assert.equal(data.year_statistics.worked_days + data.year_statistics.rest_days, 365);
});

test('get_2027_holiday_shift_calendar: RFC 5545 .ics contains shift and holiday VEVENTs', () => {
  const { data } = holidayTool.run({ country: 'china' });
  assert.equal(data.ics.format, 'RFC 5545 VCALENDAR');
  assert.equal(data.ics.shift_events, 365);
  assert.equal(data.ics.holiday_events, 7);
  assert.equal(data.ics.validation.event_count, 372);
  assert.equal(data.ics.validation.crlf, true);
  assert.equal(data.ics.validation.folded, true);
  assert.deepEqual(validateIcs(data.ics.text), data.ics.validation);
  assert.ok(data.ics.text.includes('CATEGORIES:PUBLIC-HOLIDAY'));
  assert.ok(data.ics.text.includes('CATEGORIES:SHIFT-WORK'));
  assert.ok(data.ics.text.includes('PRODID:-//jikeyan-research-mcp//2027 Holiday Shift Calendar//EN'));
  assert.ok(data.ics.text.endsWith('\r\n'));
});

test('get_2027_holiday_shift_calendar: custom 1-31 day patterns override the template', () => {
  const { data } = holidayTool.run({ country: 'japan', pattern: ['D', 'N', 'O'], start_date: '2027-01-01' });
  assert.equal(data.pattern.source, 'custom');
  assert.deepEqual(data.pattern.cycle, ['D', 'N', 'O']);
  assert.equal(data.pattern.template.id, 'custom_pattern');
  assert.equal(data.overlap.total_holidays, 17);
  assert.equal(data.ics.validation.event_count, 365 + 17);
  assert.throws(() => holidayTool.run({ country: 'japan', pattern: ['X'] }), /Invalid|enum/i);
  assert.throws(() => holidayTool.run({ country: 'japan', pattern: Array(32).fill('D') }), /too big|at most 31/i);
  assert.throws(() => holidayTool.run({ country: 'atlantis' }), /Invalid|enum/i);
  assert.throws(() => holidayTool.run({ country: 'china', template_slug: 'does-not-exist' }), /Unknown template_slug/);
});

test('get_2027_holiday_shift_calendar: web/app links and no pay-calculation red-line terms', () => {
  const { data, markdown } = holidayTool.run({ country: 'south-korea', template_slug: 'four-crews-three-shifts' });
  assert.equal(data.links.website, 'https://jipaiban.junshian.cn/calendars-2027/country/south-korea/');
  assert.equal(data.links.website_path, '/calendars-2027/country/south-korea/');
  const deep = new URL(data.links.deep_link);
  assert.equal(deep.protocol, 'jipaiban:');
  assert.equal(deep.host, 'open');
  assert.equal(deep.pathname, '/cycle');
  assert.ok(deep.searchParams.get('cycle'));
  assert.equal(deep.searchParams.get('date'), '2027-01-01');
  assert.equal(deep.searchParams.get('days'), '365');
  assert.equal(deep.searchParams.get('country'), 'south-korea');
  assert.equal(data.link_validation.status, 'validated');

  const payload = `${JSON.stringify(data)}\n${markdown}`;
  assert.doesNotMatch(payload, RED_LINE);
  assert.match(data.compliance, /No payroll, wage, overtime or salary calculation/i);
});
