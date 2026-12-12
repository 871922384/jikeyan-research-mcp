import { z } from 'zod';

export const name = 'build_pubmed_clinical_query';
export const title = 'PubMed and Europe PMC clinical query builder';
export const description = 'Build a reproducible literature-search strategy for clinical research methodology: a PubMed Boolean query with balanced parentheses, a matching Europe PMC query, a PRISMA-S source record line and a direct link to the public MeSH browser. Ten study designs are supported (randomized trial, cohort, case-control, cross-sectional, systematic review, meta-analysis, diagnostic accuracy, prediction model, quality improvement, translational research), together with optional synonyms and PICO elements. Broad scope keeps the concept plus design; narrow scope adds the supplied intervention, comparator and outcome and a has-abstract limit. Query construction only: it does not access full text, does not bypass publisher access controls and is not medical advice.';

const DESIGNS = {
  randomized_trial: {
    label: 'Randomized controlled trial',
    pubmed: '("Randomized Controlled Trial"[Publication Type] OR "randomized controlled trial"[Title/Abstract])',
    epmc: '(PUB_TYPE:"Randomized Controlled Trial" OR TITLE_ABS:"randomized controlled trial")'
  },
  observational_cohort: {
    label: 'Observational cohort',
    pubmed: '("Cohort Studies"[MeSH Terms] OR cohort[Title/Abstract] OR longitudinal[Title/Abstract])',
    epmc: '(MESH:"Cohort Studies" OR TITLE_ABS:"cohort" OR TITLE_ABS:"longitudinal")'
  },
  case_control: {
    label: 'Case-control',
    pubmed: '("Case-Control Studies"[MeSH Terms] OR "case-control"[Title/Abstract])',
    epmc: '(MESH:"Case-Control Studies" OR TITLE_ABS:"case-control")'
  },
  cross_sectional: {
    label: 'Cross-sectional',
    pubmed: '("Cross-Sectional Studies"[MeSH Terms] OR "cross-sectional"[Title/Abstract])',
    epmc: '(MESH:"Cross-Sectional Studies" OR TITLE_ABS:"cross-sectional")'
  },
  systematic_review: {
    label: 'Systematic review',
    pubmed: '("Systematic Review"[Publication Type] OR "systematic review"[Title/Abstract])',
    epmc: '(PUB_TYPE:"Systematic Review" OR TITLE_ABS:"systematic review")'
  },
  meta_analysis: {
    label: 'Meta-analysis',
    pubmed: '("Meta-Analysis"[Publication Type] OR "meta-analysis"[Title/Abstract])',
    epmc: '(PUB_TYPE:"Meta-Analysis" OR TITLE_ABS:"meta-analysis")'
  },
  diagnostic_accuracy: {
    label: 'Diagnostic accuracy',
    pubmed: '("Sensitivity and Specificity"[MeSH Terms] OR "diagnostic accuracy"[Title/Abstract] OR "sensitivity and specificity"[Title/Abstract])',
    epmc: '(MESH:"Sensitivity and Specificity" OR TITLE_ABS:"diagnostic accuracy" OR TITLE_ABS:"sensitivity and specificity")'
  },
  prediction_model: {
    label: 'Clinical prediction model',
    pubmed: '("Prognosis"[MeSH Terms] OR "prediction model"[Title/Abstract] OR "risk prediction"[Title/Abstract] OR "clinical prediction"[Title/Abstract])',
    epmc: '(MESH:"Prognosis" OR TITLE_ABS:"prediction model" OR TITLE_ABS:"risk prediction" OR TITLE_ABS:"clinical prediction")'
  },
  quality_improvement: {
    label: 'Quality improvement',
    pubmed: '("Quality Improvement"[MeSH Terms] OR "quality improvement"[Title/Abstract])',
    epmc: '(MESH:"Quality Improvement" OR TITLE_ABS:"quality improvement")'
  },
  translational_research: {
    label: 'Translational research',
    pubmed: '("Translational Research, Biomedical"[MeSH Terms] OR "translational research"[Title/Abstract])',
    epmc: '(MESH:"Translational Research, Biomedical" OR TITLE_ABS:"translational research")'
  }
};

export const inputSchema = z.object({
  mesh_term: z.string().min(1).max(120)
    .describe('Primary MeSH descriptor or free-text concept, e.g. "Sepsis" or "Acute Kidney Injury".'),
  design: z.enum(Object.keys(DESIGNS))
    .describe('Study design used to add a validated publication-type or MeSH filter.'),
  synonyms: z.array(z.string().min(1).max(120)).max(20).default([])
    .describe('Optional entry terms or spelling variants, OR-ed with the primary concept.'),
  intervention: z.string().min(1).max(120).optional()
    .describe('Optional PICO intervention or exposure; used by narrow scope.'),
  comparator: z.string().min(1).max(120).optional()
    .describe('Optional PICO comparator; used by narrow scope.'),
  outcome: z.string().min(1).max(120).optional()
    .describe('Optional PICO outcome; used by narrow scope.'),
  scope: z.enum(['broad', 'narrow']).default('broad')
    .describe('broad = concept AND design; narrow = concept AND design AND every supplied PICO element plus a has-abstract limit.')
}).strict();

export const LINKS = {
  mesh_zh: 'https://jikeyan.cn/mesh/',
  mesh_en: 'https://global.jikeyan.cn/en/mesh/',
  pubmed: 'https://pubmed.ncbi.nlm.nih.gov/',
  europe_pmc: 'https://europepmc.org/search',
  prisma_s: 'https://jikeyan.cn/stats/prisma-2020-systematic-review/',
  github: 'https://github.com/871922384/pubmed-mesh-clinical-queries-cli'
};

export const COMPLIANCE = 'Research-methodology query construction only. It does not retrieve full text, does not bypass publisher access controls and is not medical advice.';

const clean = value => value.replace(/["\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();

export function isBalanced(query) {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '(') depth += 1;
    else if (!quoted && ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && !quoted;
}

function picoClauses(p, wrap) {
  const fields = [
    ['intervention', p.intervention],
    ['comparator', p.comparator],
    ['outcome', p.outcome]
  ].filter(([, value]) => value !== undefined);
  return fields.map(([field, value]) => ({
    field,
    value,
    pubmed: `"${clean(value)}"[Title/Abstract]`,
    epmc: `${wrap}:"${clean(value)}"`,
    wrap
  }));
}

export function run(params) {
  const p = inputSchema.parse(params);
  const term = clean(p.mesh_term);
  const design = DESIGNS[p.design];
  const synonyms = p.synonyms.map(clean).filter(Boolean);

  const pubmedCore = [`"${term}"[MeSH Terms]`, ...synonyms.map(s => `"${s}"[Title/Abstract]`)];
  const epmcCore = [`MESH:"${term}"`, ...synonyms.map(s => `TITLE_ABS:"${s}"`)];
  const pubmedPico = picoClauses(p, 'Title/Abstract');
  const epmcPico = picoClauses(p, 'TITLE_ABS');

  const pubmedParts = [`(${pubmedCore.join(' OR ')})`, design.pubmed];
  const epmcParts = [`(${epmcCore.join(' OR ')})`, design.epmc];
  if (p.scope === 'narrow') {
    for (const clause of pubmedPico) pubmedParts.push(clause.pubmed);
    for (const clause of epmcPico) epmcParts.push(clause.epmc);
    if (pubmedPico.length === 0) pubmedParts.push('hasabstract[text]');
    if (epmcPico.length === 0) epmcParts.push('HAS_ABSTRACT:Y');
  }

  const pubmedQuery = pubmedParts.join(' AND ');
  const europePmcQuery = epmcParts.join(' AND ');
  if (!isBalanced(pubmedQuery) || !isBalanced(europePmcQuery)) {
    throw new Error('Generated query failed the balanced-parenthesis check');
  }

  const date = new Date().toISOString().slice(0, 10);
  const prismaSRecord = `PRISMA-S | database: PubMed | date: ${date} | query: ${pubmedQuery} | database: Europe PMC | date: ${date} | query: ${europePmcQuery} | limits: scope=${p.scope}; design=${p.design}`;

  const data = {
    tool: name,
    input: {
      mesh_term: term,
      design: p.design,
      design_label: design.label,
      synonyms,
      intervention: p.intervention ?? null,
      comparator: p.comparator ?? null,
      outcome: p.outcome ?? null,
      scope: p.scope
    },
    pubmed_query: pubmedQuery,
    europe_pmc_query: europePmcQuery,
    prisma_s_record: prismaSRecord,
    parentheses_balanced: true,
    concept_terms: 1 + synonyms.length,
    pico_elements_used: p.scope === 'narrow' ? pubmedPico.map(c => c.field) : [],
    limits: p.scope === 'narrow'
      ? (pubmedPico.length === 0 ? ['has abstract'] : [])
      : ['no additional limit beyond concept and design'],
    links: LINKS,
    compliance: COMPLIANCE
  };

  const md = [
    '# PubMed / Europe PMC clinical query',
    '',
    `- **Concept**: ${term} (${1 + synonyms.length} term${synonyms.length ? 's' : ''})`,
    `- **Design**: ${design.label} (\`${p.design}\`)`,
    `- **Scope**: ${p.scope}`,
    '',
    '## PubMed',
    '```text',
    pubmedQuery,
    '```',
    '',
    '## Europe PMC',
    '```text',
    europePmcQuery,
    '```',
    '',
    '## PRISMA-S record',
    '```text',
    prismaSRecord,
    '```',
    '',
    `- **Balanced parentheses**: yes`,
    `- **MeSH browser**: ${LINKS.mesh_en}`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown: md };
}

export const __testing = { DESIGNS, clean, isBalanced };
