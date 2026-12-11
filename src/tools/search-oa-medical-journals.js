import { z } from 'zod';
import { loadOaMedicalJournals } from '../lib/data.js';
import { buildLink } from '../lib/links.js';

export const name = 'search_oa_medical_journals';
export const title = 'Offline search of 7,500 open-access medical journals';

export const description = 'Search a bundled, offline index of 7,500 real DOAJ- and OpenAlex-listed open-access medical journals in well under a second, with no network access and no API key. Filter by journal title / ISSN keyword, one of 41 medical discipline slugs, an explicit no-APC (diamond / no article processing charge) flag, and a result limit of 1-50; results are ranked by OpenAlex works_count. Every hit carries validated first-party journal pages (https://jikeyan.cn/journals/<slug>/ and https://global.jikeyan.cn/en/journals/<slug>/), a one-click OA finder link and a submission-timeline link. Contains directory and open-access/APC metadata only: no commercial metrics, no Impact Factor, no Clarivate JCR, no CAS partition data, and no paywall circumvention.';

export const COMPLIANCE = 'Offline open-access directory metadata only: journal title, ISSN/eISSN, discipline tags, APC status and publication volume. No commercial metrics or citation-ranking data, no paywall circumvention and no full-text redistribution.';

const corpus = loadOaMedicalJournals();
const SUBJECT_SLUGS = corpus.subjects.map(s => s.slug);
const SUBJECT_BY_SLUG = new Map(corpus.subjects.map(s => [s.slug, s]));

export const inputSchema = z.object({
  query: z.string().trim().min(1).max(160).optional()
    .describe('Optional keyword matched case-insensitively against journal title, ISSN, eISSN and slug (for example "cardiology" or "2365-6271").'),
  subject: z.enum(SUBJECT_SLUGS).optional()
    .describe('Optional medical discipline slug, one of the 41 facets in the dataset (for example medicine, oncology, nursing, public-health).'),
  no_apc_only: z.boolean().default(false)
    .describe('When true, keep only journals explicitly recorded as charging no article processing charge (has_apc = false). Unknown APC status is excluded.'),
  limit: z.number().int().min(1).max(50).default(10)
    .describe('Maximum number of journals to return (1-50), ranked by OpenAlex works_count descending.')
}).strict();

const normalize = value => String(value ?? '').toLowerCase().trim();

function matchesQuery(journal, needle) {
  if (!needle) return true;
  return [journal.title, journal.issn, journal.eissn, journal.slug]
    .some(value => value && normalize(value).includes(needle));
}

function journalLinks(journal) {
  const identifier = journal.eissn ?? journal.issn;
  const journalZh = buildLink(`https://jikeyan.cn/journals/${journal.slug}/`);
  const journalEn = buildLink(`https://global.jikeyan.cn/en/journals/${journal.slug}/`);
  const oaFinder = buildLink('https://jikeyan.cn/tools/oa-finder/', { q: identifier }, ['q']);
  const timeline = buildLink(
    'https://jikeyan.cn/tools/submission-timeline/',
    { journal: journal.slug, issn: identifier },
    ['journal']
  );
  return {
    journal_zh: journalZh.url,
    journal_en: journalEn.url,
    oa_finder: oaFinder.url,
    submission_timeline: timeline.url
  };
}

export function run(params = {}) {
  const input = inputSchema.parse(params);
  const needle = normalize(input.query);
  if (input.subject && !SUBJECT_BY_SLUG.has(input.subject)) {
    throw new Error(`Unknown subject "${input.subject}". Use one of the 41 dataset facets.`);
  }

  const matched = corpus.journals.filter(journal => {
    if (input.subject && !journal.subjects.includes(input.subject)) return false;
    if (input.no_apc_only && journal.has_apc !== false) return false;
    return matchesQuery(journal, needle);
  });

  matched.sort((a, b) =>
    (b.works_count - a.works_count) || a.title.localeCompare(b.title, 'en'));

  const results = matched.slice(0, input.limit).map((journal, index) => ({
    rank: index + 1,
    slug: journal.slug,
    title: journal.title,
    issn: journal.issn,
    eissn: journal.eissn,
    subjects: journal.subjects,
    subject_labels: journal.subjects.map(slug => {
      const subject = SUBJECT_BY_SLUG.get(slug);
      return { slug, en: subject.en, zh: subject.zh };
    }),
    has_apc: journal.has_apc,
    apc_status: journal.has_apc === false ? 'no_apc' : journal.has_apc === true ? 'apc' : 'unknown',
    works_count: journal.works_count,
    links: journalLinks(journal)
  }));

  const data = {
    tool: name,
    query: input.query ?? null,
    filters: {
      subject: input.subject ?? null,
      no_apc_only: input.no_apc_only,
      limit: input.limit
    },
    dataset: {
      name: corpus.name,
      version: corpus.version,
      license: corpus.license,
      snapshot_date: corpus.provenance?.snapshot_date ?? null,
      sources: corpus.provenance?.sources ?? [],
      journal_count: corpus.journal_count,
      subject_count: corpus.subject_count
    },
    total_matches: matched.length,
    returned: results.length,
    sort: 'works_count_desc',
    subjects: corpus.subjects,
    results,
    compliance: COMPLIANCE
  };

  const markdown = [
    `# Open-access medical journals: ${matched.length} match${matched.length === 1 ? '' : 'es'}`,
    '',
    `Offline index of ${corpus.journal_count} journals across ${corpus.subject_count} disciplines` +
      `${input.subject ? `; subject=${input.subject}` : ''}` +
      `${input.no_apc_only ? '; no-APC only' : ''}; ranked by OpenAlex works_count.`,
    '',
    '| # | Journal | ISSN / eISSN | Subjects | APC | Works | Links |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...results.map(r => `| ${r.rank} | ${r.title} | ${r.eissn ?? r.issn} | ${r.subjects.join(', ')} | ${r.apc_status} | ${r.works_count} | [中文](${r.links.journal_zh}) · [EN](${r.links.journal_en}) · [OA finder](${r.links.oa_finder}) · [Timeline](${r.links.submission_timeline}) |`),
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
