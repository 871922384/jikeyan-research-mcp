import { z } from 'zod';

export const name = 'generate_prisma_2020_flow';
export const title = 'PRISMA 2020 flow diagram and conservation checks';
export const description = 'Turn PRISMA 2020 screening counts into a publication-ready vector SVG flow diagram and a Markdown summary table, while checking four arithmetic conservation identities: identified total = database + register records; screened = identified - duplicates; assessed = screened - excluded; included = assessed - reports excluded. Returns the raw SVG string (save it as prisma-2020-flow.svg), a stage-by-stage table, pass/fail detail for each identity and a compact summary. Reporting-methodology arithmetic only: it does not collect literature, does not contain human-subject records and is not medical advice.';

const count = z.number().int().min(0).max(100000000);

export const inputSchema = z.object({
  records_databases: count.describe('Records identified from bibliographic databases.'),
  records_registers: count.describe('Records identified from trial or study registers.'),
  records_identified_total: count.describe('Total records identified before de-duplication.'),
  duplicates_removed: count.describe('Duplicate records removed before screening.'),
  records_screened: count.describe('Records screened at title and abstract.'),
  records_excluded: count.describe('Records excluded at title and abstract.'),
  reports_sought: count.describe('Reports sought for retrieval.'),
  reports_not_retrieved: count.describe('Reports not retrieved.'),
  reports_assessed: count.describe('Reports assessed for eligibility.'),
  reports_excluded: count.describe('Reports excluded after full-text assessment.'),
  studies_included: count.describe('Studies included in the final review.')
}).strict();

export const LINKS = {
  prisma_zh: 'https://jikeyan.cn/stats/prisma-2020-systematic-review/',
  prisma_en: 'https://global.jikeyan.cn/en/stats/prisma-2020-systematic-review/',
  tool_zh: 'https://jikeyan.cn/tools/prisma-2020-flow-diagram/',
  tool_en: 'https://global.jikeyan.cn/en/tools/prisma-2020-flow-diagram/',
  github: 'https://github.com/871922384/medical-systematic-review-prisma-cli'
};

export const COMPLIANCE = 'Reporting-methodology arithmetic only. No literature records, no human-subject records and no medical advice are included or implied.';

const esc = value => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function box(x, y, width, height, title, lines) {
  const text = [
    `<text x="${x + 16}" y="${y + 25}" class="box-title">${esc(title)}</text>`,
    ...lines.map((line, index) =>
      `<text x="${x + 16}" y="${y + 50 + index * 20}" class="box-line">${esc(line)}</text>`)
  ];
  return `<g><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="6" class="box"/>${text.join('')}</g>`;
}

function arrow(x1, y1, x2, y2) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="arrow"/>`;
}

function buildSvg(p, derived, valid) {
  const stage = (y, label) => `<text x="24" y="${y}" class="stage">${esc(label)}</text>`;
  const status = valid
    ? 'All four conservation identities pass'
    : 'One or more conservation identities fail — inspect the checks';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="760" viewBox="0 0 920 760" role="img" aria-labelledby="prisma-title prisma-desc">
<title id="prisma-title">PRISMA 2020 flow diagram</title>
<desc id="prisma-desc">Screening counts with four arithmetic conservation checks.</desc>
<defs>
  <marker id="arrowhead" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
    <path d="M0,0 L10,4 L0,8 z" fill="#1f2937"/>
  </marker>
  <style>
    .box{fill:#ffffff;stroke:#1f2937;stroke-width:1.5}
    .box-title{font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:700;fill:#111827}
    .box-line{font-family:Helvetica,Arial,sans-serif;font-size:13px;fill:#374151}
    .stage{font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;fill:#4b5563;text-transform:uppercase}
    .arrow{stroke:#1f2937;stroke-width:1.5;fill:none;marker-end:url(#arrowhead)}
    .title{font-family:Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;fill:#111827}
    .note{font-family:Helvetica,Arial,sans-serif;font-size:11px;fill:#6b7280}
    .status-ok{font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;fill:#047857}
    .status-bad{font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;fill:#b91c1c}
  </style>
</defs>
<rect width="920" height="760" fill="#f9fafb"/>
<text x="24" y="34" class="title">PRISMA 2020 flow of records and reports</text>
${stage(66, 'Identification')}
${box(40, 78, 400, 112, 'Records identified', [
    `Databases (n = ${p.records_databases})`,
    `Registers (n = ${p.records_registers})`,
    `Total identified (n = ${p.records_identified_total})`
  ])}
${box(520, 78, 360, 72, 'Duplicates removed', [`n = ${p.duplicates_removed}`])}
${arrow(440, 124, 520, 124)}
${arrow(240, 190, 240, 238)}
${stage(232, 'Screening')}
${box(40, 238, 400, 90, 'Records screened', [`n = ${p.records_screened}`])}
${box(520, 238, 360, 72, 'Records excluded', [`n = ${p.records_excluded}`])}
${arrow(440, 282, 520, 282)}
${arrow(240, 328, 240, 386)}
${stage(380, 'Eligibility')}
${box(40, 386, 400, 124, 'Reports sought and assessed', [
    `Reports sought (n = ${p.reports_sought})`,
    `Not retrieved (n = ${p.reports_not_retrieved})`,
    `Reports assessed (n = ${p.reports_assessed})`
  ])}
${box(520, 402, 360, 72, 'Reports excluded', [`n = ${p.reports_excluded}`])}
${arrow(440, 450, 520, 450)}
${arrow(240, 510, 240, 568)}
${stage(560, 'Included')}
${box(40, 568, 400, 84, 'Studies included in review', [`n = ${p.studies_included}`])}
<text x="40" y="690" class="${valid ? 'status-ok' : 'status-bad'}">${esc(status)}</text>
<text x="40" y="712" class="note">Counts supplied by the caller. Save this SVG as prisma-2020-flow.svg.</text>
<text x="40" y="730" class="note">Generated by jikeyan-research-mcp generate_prisma_2020_flow.</text>
</svg>`;
}

export function run(params) {
  const p = inputSchema.parse(params);

  const derived = {
    identified_total: p.records_databases + p.records_registers,
    after_duplicates: p.records_identified_total - p.duplicates_removed,
    after_title_abstract: p.records_screened - p.records_excluded,
    after_full_text: p.reports_assessed - p.reports_excluded,
    reports_retrieved: p.reports_sought - p.reports_not_retrieved
  };

  const checks = [
    {
      id: 1,
      label: 'identified total = databases + registers',
      left: p.records_identified_total,
      right: p.records_databases + p.records_registers
    },
    {
      id: 2,
      label: 'screened = identified total - duplicates removed',
      left: p.records_screened,
      right: p.records_identified_total - p.duplicates_removed
    },
    {
      id: 3,
      label: 'assessed = screened - excluded at title/abstract',
      left: p.reports_assessed,
      right: p.records_screened - p.records_excluded
    },
    {
      id: 4,
      label: 'included = assessed - reports excluded',
      left: p.studies_included,
      right: p.reports_assessed - p.reports_excluded
    }
  ].map(check => ({ ...check, pass: check.left === check.right, difference: check.left - check.right }));

  const valid = checks.every(check => check.pass);
  const failed = checks.filter(check => !check.pass);
  const soughtConsistent = derived.reports_retrieved === p.reports_assessed;

  const rows = [
    ['Records identified from databases', p.records_databases],
    ['Records identified from registers', p.records_registers],
    ['Records identified, total', p.records_identified_total],
    ['Duplicates removed', p.duplicates_removed],
    ['Records screened', p.records_screened],
    ['Records excluded', p.records_excluded],
    ['Reports sought for retrieval', p.reports_sought],
    ['Reports not retrieved', p.reports_not_retrieved],
    ['Reports assessed for eligibility', p.reports_assessed],
    ['Reports excluded', p.reports_excluded],
    ['Studies included in review', p.studies_included]
  ];

  const markdownTable = [
    '| PRISMA 2020 stage | n |',
    '| --- | ---: |',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`)
  ].join('\n');

  const svg = buildSvg(p, derived, valid);

  const data = {
    tool: name,
    counts: {
      records_databases: p.records_databases,
      records_registers: p.records_registers,
      records_identified_total: p.records_identified_total,
      duplicates_removed: p.duplicates_removed,
      records_screened: p.records_screened,
      records_excluded: p.records_excluded,
      reports_sought: p.reports_sought,
      reports_not_retrieved: p.reports_not_retrieved,
      reports_assessed: p.reports_assessed,
      reports_excluded: p.reports_excluded,
      studies_included: p.studies_included
    },
    derived,
    checks,
    valid,
    failed_checks: failed.map(check => check.id),
    sought_retrieval_consistent: soughtConsistent,
    svg,
    svg_filename: 'prisma-2020-flow.svg',
    markdown_table: markdownTable,
    summary: `${p.studies_included} studies included from ${p.records_identified_total} identified records; ${checks.filter(c => c.pass).length}/4 conservation identities pass.`,
    links: LINKS,
    compliance: COMPLIANCE
  };

  const md = [
    '# PRISMA 2020 flow diagram',
    '',
    markdownTable,
    '',
    `**Summary**: ${data.summary}`,
    '',
    '## Conservation checks',
    ...checks.map(check =>
      `- ${check.pass ? 'PASS' : 'FAIL'} — ${check.label} (${check.left} vs ${check.right})`),
    '',
    `- **Reports retrieved consistency**: ${soughtConsistent ? 'pass' : 'does not match assessed reports'} (${derived.reports_retrieved} vs ${p.reports_assessed})`,
    `- **SVG**: ${svg.length} characters, save as \`${data.svg_filename}\``,
    `- **Diagram tool**: ${LINKS.tool_en}`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown: md };
}

export const __testing = { buildSvg, esc };
