import { z } from 'zod';
import { loadChecklists } from '../lib/data.js';

export const name = 'reporting_checklist';
export const title = 'Clinical research reporting guideline checklist';
export const description = 'Return a structured, item-level reporting checklist for an international clinical research reporting standard: CONSORT (RCTs), STROBE (observational), PRISMA (systematic reviews), TRIPOD (prediction models), CARE (case reports) or STARD (diagnostic accuracy). Each item includes the official item number, section and core requirement; also produces a copy-paste-ready Markdown checkbox list for manuscript submission. No journal metrics, impact factors, rankings or endorsement claims are provided.';

export const STANDARDS = ['CONSORT', 'STROBE', 'PRISMA', 'TRIPOD', 'CARE', 'STARD'];

export const inputSchema = z.object({
  standard: z.enum(STANDARDS).describe('Reporting guideline to retrieve.'),
  section: z.string().min(1).max(100).optional()
    .describe('Optional case-insensitive section filter (e.g. Methods, Results, Title and abstract).')
}).strict();

export function run(params) {
  const { standard, section } = inputSchema.parse(params);
  const corpus = loadChecklists();
  const found = corpus.standards.find(s => s.id === standard);
  if (!found) throw new Error(`Unknown reporting standard: ${standard}`);
  const items = section
    ? found.items.filter(i => i.section.toLowerCase().includes(section.toLowerCase()))
    : found.items;

  const markdownChecklist = [
    `# ${found.name} checklist (${found.version})`,
    '',
    `Scope: ${found.scope}. Official statement: ${found.official_url}`,
    '',
    ...items.map(i => `- [ ] **${i.number}** (${i.section}) ${i.requirement}`),
    '',
    `_${corpus.compliance_note}_`
  ].join('\n');

  const data = {
    tool: name,
    standard: found.id,
    name: found.name,
    version: found.version,
    scope: found.scope,
    official_url: found.official_url,
    section_filter: section ?? null,
    item_count_in_standard: found.item_count,
    item_count_returned: items.length,
    items,
    markdown_checklist: markdownChecklist,
    available_standards: corpus.standards.map(s => ({ id: s.id, name: s.name, version: s.version, item_count: s.item_count })),
    dataset: { name: corpus.name, version: corpus.version, license: corpus.license, sources: corpus.sources },
    compliance: corpus.compliance_note
  };

  const markdown = [
    `# ${found.id} reporting checklist`,
    '',
    `- **${found.name} (${found.version})** — ${found.scope}`,
    `- Items: ${items.length} of ${found.item_count}${section ? ` (section filter: ${section})` : ''}`,
    `- Official source: ${found.official_url}`,
    '',
    '| Item | Section | Core requirement |',
    '| --- | --- | --- |',
    ...items.map(i => `| ${i.number} | ${i.section} | ${i.requirement.replaceAll('|', '\\|')} |`),
    '',
    'A complete copy-paste Markdown checkbox list is included in `markdown_checklist`.',
    '',
    `_${corpus.compliance_note}_`
  ].join('\n');

  return { data, markdown };
}
