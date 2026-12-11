import { z } from 'zod';
import { loadGlossary } from '../lib/data.js';

export const name = 'lookup_clinical_glossary';
export const title = 'Clinical research glossary lookup (120 bilingual terms)';

export const description = 'Look up one of 120 core clinical research, epidemiology, biostatistics and trial-methodology concepts by English or Chinese name, abbreviation or keyword (for example "hazard ratio", "HR", "CONSORT", "ITT", "随机对照" or "p-value"). Returns the standard bilingual definition, core formula or interpretation rule, common reviewer pitfalls, a manuscript-ready example sentence and the authoritative Chinese and English glossary pages. Educational methodology reference only: not medical diagnosis, treatment or prescribing advice, and no patient data are included.';

export const COMPLIANCE = 'Educational methodology reference only. Definitions, formulas and example sentences are not medical diagnosis, treatment or prescribing advice, and are not a substitute for a qualified statistician or clinician. No patient-level data are included.';

const corpus = loadGlossary();
const CATEGORY_IDS = corpus.categories.map(c => c.id);
const CATEGORY_BY_ID = new Map(corpus.categories.map(c => [c.id, c]));

export const inputSchema = z.object({
  query: z.string().trim().min(1).max(120)
    .describe('English or Chinese term, abbreviation or keyword, for example "hazard ratio", "HR", "CONSORT", "ITT", "随机对照" or "p-value".'),
  category: z.enum(CATEGORY_IDS).optional()
    .describe('Optional glossary category filter, one of the 15 categories in the dataset (for example survival, trial, diagnostic, meta, reporting, prediction).'),
  lang: z.enum(['en', 'zh']).default('en')
    .describe('Language for the returned definition, interpretation, pitfall and example sentence: en (default) or zh (Simplified Chinese).'),
  limit: z.number().int().min(1).max(20).default(5)
    .describe('Maximum number of matching concepts to return (1-20). Exact abbreviation and term matches rank first.')
}).strict();

const normalize = value => String(value ?? '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[–—]/g, '-')
  .trim();

function scoreTerm(term, needle) {
  const slug = normalize(term.slug);
  const title = normalize(term.term);
  const abbreviations = (term.abbreviations ?? []).map(normalize);
  const names = Object.values(term.names ?? {}).map(normalize);
  const definitions = Object.values(term.definition ?? {}).map(normalize);
  const context = [
    ...Object.values(term.scenario ?? {}),
    ...Object.values(term.pitfall ?? {}),
    ...Object.values(term.sentence ?? {})
  ].map(normalize);

  let score = 0;
  if (abbreviations.some(value => value === needle)) score = Math.max(score, 120);
  if (title === needle || names.some(value => value === needle)) score = Math.max(score, 110);
  if (slug === needle) score = Math.max(score, 100);
  if (abbreviations.some(value => value.split(/\s+/).includes(needle))) score = Math.max(score, 95);
  if (names.some(value => value.split(/[\s\-/]+/).includes(needle))) score = Math.max(score, 90);
  if (abbreviations.some(value => value.startsWith(needle)) || title.startsWith(needle)) score = Math.max(score, 75);
  if ([title, slug, ...abbreviations, ...names].some(value => value.includes(needle))) score = Math.max(score, 55);
  if (needle.length > 3) {
    if (definitions.some(value => value.includes(needle))) score = Math.max(score, 30);
    if (context.some(value => value.includes(needle))) score = Math.max(score, 10);
  }
  return score;
}

function localized(record, lang) {
  if (!record) return null;
  if (lang === 'zh') return record['zh-CN'] ?? record.zh ?? record.en ?? null;
  return record.en ?? record['zh-CN'] ?? null;
}

export function run(params = {}) {
  const input = inputSchema.parse(params);
  const needle = normalize(input.query);
  const category = input.category ? CATEGORY_BY_ID.get(input.category) : null;
  if (input.category && !category) throw new Error(`Unknown category "${input.category}".`);

  const scored = corpus.terms
    .filter(term => !input.category || term.category === input.category)
    .map(term => ({ term, score: scoreTerm(term, needle) }))
    .filter(item => item.score > 0)
    .sort((a, b) => (b.score - a.score) || a.term.term.localeCompare(b.term.term, 'en'));

  const results = scored.slice(0, input.limit).map(({ term, score }, index) => {
    const categoryMeta = CATEGORY_BY_ID.get(term.category);
    return {
      rank: index + 1,
      relevance: score,
      slug: term.slug,
      term: term.term,
      term_zh: term.names?.['zh-CN'] ?? null,
      abbreviations: term.abbreviations ?? [],
      category: {
        id: term.category,
        en: categoryMeta?.labels?.en ?? term.category,
        zh: categoryMeta?.labels?.['zh-CN'] ?? term.category
      },
      definition: localized(term.definition, input.lang),
      formula: term.formula ?? null,
      interpretation: localized(term.scenario, input.lang),
      pitfall: localized(term.pitfall, input.lang),
      manuscript_sentence: localized(term.sentence, input.lang),
      links: term.links
    };
  });

  const data = {
    tool: name,
    query: input.query,
    filters: {
      category: input.category ?? null,
      lang: input.lang,
      limit: input.limit
    },
    dataset: {
      name: corpus.name,
      version: corpus.version,
      license: corpus.license,
      term_count: corpus.term_count,
      category_count: corpus.categories.length
    },
    total_matches: scored.length,
    returned: results.length,
    results,
    compliance: COMPLIANCE
  };

  const markdown = [
    `# Clinical glossary: ${scored.length} match${scored.length === 1 ? '' : 'es'}`,
    '',
    `Searched ${corpus.term_count} bilingual concepts${input.category ? ` in category ${input.category}` : ''}; returning ${results.length} in ${input.lang}.`,
    '',
    ...(results.length
      ? results.flatMap(r => [
        `## ${r.rank}. ${r.term}${r.term_zh ? ` / ${r.term_zh}` : ''}${r.abbreviations.length ? ` (${r.abbreviations.join(', ')})` : ''}`,
        '',
        `- **Category**: ${r.category.en} / ${r.category.zh}`,
        `- **Definition**: ${r.definition}`,
        `- **Formula / interpretation**: ${r.formula ?? r.interpretation ?? 'n/a'}`,
        `- **Reviewer pitfall**: ${r.pitfall}`,
        `- **Manuscript sentence**: ${r.manuscript_sentence}`,
        `- **Pages**: [中文](${r.links.zh}) · [English](${r.links.en})`,
        ''
      ])
      : ['_No matching concept. Try a broader term, an abbreviation, or omit the category filter._']),
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
