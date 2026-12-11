import { z } from 'zod';
import { loadPhrasebank } from '../lib/data.js';

export const name = 'search_sci_phrasebank';
export const title = 'Bilingual SCI medical-writing phrasebank search';
export const description = 'Search a built-in, expert-authored bilingual (English + Simplified Chinese) phrasebank of 128 publishable academic sentence patterns for clinical and medical SCI manuscripts. Sections: Abstract, Introduction, Methods, Ethics & Statistics, Results, Discussion & Limitations, Cover Letter, Response to Reviewers. Filter by section, keyword and language; returns matching en/zh sentence pairs with categories and stable IDs. Bracketed tokens such as [N] or [intervention] are placeholders, not patient data.';

export const SECTIONS = ['Abstract', 'Introduction', 'Methods', 'Ethics & Statistics', 'Results',
  'Discussion & Limitations', 'Cover Letter', 'Response to Reviewers'];

export const inputSchema = z.object({
  section: z.enum(SECTIONS).optional().describe('Filter to one manuscript section.'),
  keyword: z.string().min(1).max(120).optional()
    .describe('Case-insensitive substring search over English text, Chinese text, category and section.'),
  language: z.enum(['en', 'zh', 'both']).default('both')
    .describe('Return English-only (en), Chinese-only (zh) or both (both) fields for each matching phrase.'),
  limit: z.number().int().min(1).max(128).default(20).describe('Maximum number of matches to return (1-128).')
}).strict();

export function run(params) {
  const { section, keyword, language, limit } = inputSchema.parse(params);
  const needle = keyword?.toLowerCase();
  const all = loadPhrasebank();
  const matched = all.filter(row => {
    if (section && row.section !== section) return false;
    if (needle) {
      const haystack = `${row.en} ${row.zh} ${row.category} ${row.section} ${row.id}`.toLowerCase();
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });
  const results = matched.slice(0, limit).map(row => ({
    id: row.id,
    section: row.section,
    category: row.category,
    ...(language === 'zh' ? {} : { en: row.en }),
    ...(language === 'en' ? {} : { zh: row.zh })
  }));

  const data = {
    tool: name,
    filters: { section: section ?? null, keyword: keyword ?? null, language, limit },
    corpus_size: all.length,
    total_matched: matched.length,
    returned: results.length,
    truncated: matched.length > results.length,
    sections: SECTIONS,
    results,
    link: 'https://jikeyan.cn/phrasebank/',
    license: 'CC-BY-4.0 (dataset) / MIT (code)',
    note: 'Bracketed tokens are placeholders for study-specific values; no patient-level or identifiable data is included.'
  };

  const markdown = [
    '# SCI medical phrasebank results',
    '',
    `- Corpus: ${all.length} bilingual phrases across ${SECTIONS.length} sections; matched ${matched.length}; returning ${results.length}.`,
    `- Filters: section=${section ?? 'any'}, keyword=${keyword ?? 'any'}, language=${language}.`,
    '',
    ...(results.length
      ? results.map(r => `- **${r.id}** [${r.section} / ${r.category}]${r.en ? ` ${r.en}` : ''}${r.zh ? ` / ${r.zh}` : ''}`)
      : ['_No matches. Try a broader keyword or omit the section filter._']),
    '',
    `Browse all phrases: ${data.link}`
  ].join('\n');

  return { data, markdown };
}
