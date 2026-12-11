import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson } from './helpers.js';
import * as journals from '../../src/tools/search-oa-medical-journals.js';
import { loadOaMedicalJournals } from '../../src/lib/data.js';

const RED_LINE = /Impact Factor|Clarivate|JCR|影响因子|中科院分区|算薪|工资|加班费|三倍工资/;

test('OA journal dataset: 5,000 real journals, 40 subjects, complete identifiers', () => {
  const corpus = loadOaMedicalJournals();
  const raw = readJson('datasets/oa-medical-journals-5000.json');
  assert.equal(corpus.journal_count, 5000);
  assert.equal(corpus.journals.length, 5000);
  assert.equal(corpus.subject_count, 40);
  assert.equal(corpus.subjects.length, 40);
  assert.equal(new Set(corpus.subjects.map(s => s.slug)).size, 40);
  assert.equal(new Set(corpus.journals.map(j => j.slug)).size, 5000);
  assert.equal(raw.license, 'CC-BY-4.0');
  const slugs = new Set(corpus.subjects.map(s => s.slug));
  for (const journal of corpus.journals) {
    assert.ok(journal.slug && journal.title, journal.slug);
    assert.ok(journal.issn || journal.eissn, `${journal.slug} has no ISSN`);
    assert.ok(journal.subjects.length >= 1 && journal.subjects.length <= 6, journal.slug);
    assert.ok(journal.subjects.every(s => slugs.has(s)), `${journal.slug} unknown subject`);
    assert.ok([true, false, null].includes(journal.has_apc), journal.slug);
    assert.ok(Number.isInteger(journal.works_count) && journal.works_count >= 0, journal.slug);
  }
  assert.equal(corpus.journals.filter(j => j.has_apc === false).length, 1582);
});

test('search_oa_medical_journals: keyword, ISSN and discipline filters', () => {
  const byKeyword = journals.run({ query: 'cardiology', limit: 5 }).data;
  assert.ok(byKeyword.total_matches > 0);
  assert.equal(byKeyword.returned, 5);
  for (const hit of byKeyword.results) {
    assert.ok([hit.title, hit.slug, hit.issn, hit.eissn].filter(Boolean)
      .some(value => value.toLowerCase().includes('cardiology')), hit.slug);
  }

  const byIssn = journals.run({ query: '2365-6271' }).data;
  assert.equal(byIssn.total_matches, 1);
  assert.equal(byIssn.results[0].slug, '3d-printing-in-medicine');

  const bySubject = journals.run({ subject: 'nursing', limit: 50 }).data;
  assert.ok(bySubject.total_matches > 300);
  assert.equal(bySubject.returned, 50);
  assert.ok(bySubject.results.every(hit => hit.subjects.includes('nursing')));
});

test('search_oa_medical_journals: no-APC filter, ranking and limits', () => {
  const noApc = journals.run({ no_apc_only: true, limit: 50 }).data;
  assert.ok(noApc.total_matches > 0);
  assert.ok(noApc.results.every(hit => hit.has_apc === false && hit.apc_status === 'no_apc'));

  const all = journals.run({ limit: 50 }).data;
  assert.equal(all.returned, 50);
  assert.ok(all.results.every((hit, index) => index === 0 || all.results[index - 1].works_count >= hit.works_count));

  const defaults = journals.run({}).data;
  assert.equal(defaults.filters.limit, 10);
  assert.equal(defaults.returned, 10);
  assert.throws(() => journals.run({ limit: 51 }), /less than or equal to 50|Invalid/);
  assert.throws(() => journals.run({ subject: 'astrology' }), /Invalid|enum/i);
  assert.throws(() => journals.run({ query: 'x', extra: true }), /Unrecognized|Invalid/);
});

test('search_oa_medical_journals: links are real first-party URLs with encoded identifiers', () => {
  const { data, markdown } = journals.run({ query: '2365-6271' });
  for (const hit of data.results) {
    assert.equal(hit.links.journal_zh, `https://jikeyan.cn/journals/${hit.slug}/`);
    assert.equal(hit.links.journal_en, `https://global.jikeyan.cn/en/journals/${hit.slug}/`);
    const oa = new URL(hit.links.oa_finder);
    assert.equal(oa.origin, 'https://jikeyan.cn');
    assert.equal(oa.pathname, '/tools/oa-finder/');
    assert.equal(oa.searchParams.get('q'), hit.eissn ?? hit.issn);
    const timeline = new URL(hit.links.submission_timeline);
    assert.equal(timeline.origin, 'https://jikeyan.cn');
    assert.equal(timeline.pathname, '/tools/submission-timeline/');
    assert.equal(timeline.searchParams.get('journal'), hit.slug);
  }
  assert.match(markdown, /^# Open-access medical journals/);
  assert.ok(markdown.includes('OA finder'));
});

test('search_oa_medical_journals: no commercial-metric or pay red-line terms in output', () => {
  const payload = JSON.stringify([
    journals.run({ query: 'nursing', limit: 50 }).data,
    journals.run({ subject: 'medicine', no_apc_only: true, limit: 50 }).data,
    journals.run({ query: 'zzzz-no-match' }).data
  ]);
  assert.doesNotMatch(payload, RED_LINE);
  assert.match(journals.COMPLIANCE, /No commercial metrics/i);
});
