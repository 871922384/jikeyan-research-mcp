import { z } from 'zod';
import { loadStudyProtocols } from '../lib/data.js';

export const name = 'design_clinical_study_protocol';
export const title = 'Clinical study protocol blueprint designer';

export const description = 'Generate a structured protocol skeleton for eight clinical study designs: randomised controlled trial (rct), cohort, case-control, cross-sectional, diagnostic accuracy, systematic review / meta-analysis, case report and clinical prediction model. Returns the PICO/PECO/CARE elements, the matching reporting standard (CONSORT, STROBE, STARD, PRISMA, CARE or TRIPOD), recommended statistical methods, a sample-size entry point and formula hint, a key bias-control checklist, a submission timeline, and direct links to the corresponding Jikeyan tool and guideline pages. For research methodology planning only; it does not provide medical diagnosis, treatment advice or patient data collection.';

export const COMPLIANCE = 'For research methodology planning only. Does not constitute medical diagnosis, treatment advice or patient data collection, and does not claim hospital or institutional endorsement. 仅用于科研方法学规划，不构成医疗诊断或患者数据采集。';

const corpus = loadStudyProtocols();
const BLUEPRINTS = new Map(corpus.blueprints.map(item => [item.id, item]));
const STUDY_TYPES = corpus.study_types;
const OUTCOME_TYPES = corpus.outcome_types;

export const inputSchema = z.object({
  study_type: z.enum(STUDY_TYPES)
    .describe('Clinical study design: rct, cohort, case_control, cross_sectional, diagnostic, meta_analysis, case_report or prediction_model.'),
  outcome_type: z.enum(OUTCOME_TYPES).optional()
    .describe('Optional primary outcome type: binary, continuous, survival or diagnostic_accuracy. When omitted, the design default is returned.'),
  lang: z.enum(['en', 'zh']).default('en')
    .describe('Language for the returned protocol fields: en (default) or zh (Simplified Chinese).')
}).strict();

const pick = (value, lang) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  return lang === 'zh' ? (value.zh ?? value.en ?? null) : (value.en ?? value.zh ?? null);
};

export function run(params = {}) {
  const input = inputSchema.parse(params);
  const blueprint = BLUEPRINTS.get(input.study_type);
  if (!blueprint) throw new Error(`Unknown study_type: ${input.study_type}`);

  const selectedOutcome = input.outcome_type ?? null;
  const outcomeSupported = selectedOutcome ? blueprint.outcome_support.includes(selectedOutcome) : null;
  const methods = selectedOutcome
    ? (blueprint.recommended_methods[selectedOutcome] ?? blueprint.default_methods)
    : blueprint.default_methods;

  const elements = Object.fromEntries(
    Object.entries(blueprint.elements).map(([key, value]) => [key, pick(value, input.lang)])
  );

  const data = {
    tool: name,
    study_type: blueprint.id,
    name: pick(blueprint.name, input.lang),
    design_family: pick(blueprint.design_family, input.lang),
    framework: blueprint.framework,
    lang: input.lang,
    elements,
    reporting_standard: blueprint.reporting_standard,
    outcome_type: selectedOutcome,
    outcome_supported: outcomeSupported,
    available_outcome_types: blueprint.outcome_support,
    statistical_methods: pick(methods, input.lang),
    default_methods: pick(blueprint.default_methods, input.lang),
    sample_size: {
      entry: pick(blueprint.sample_size.entry, input.lang),
      formula_hint: pick(blueprint.sample_size.formula_hint, input.lang)
    },
    bias_controls: blueprint.bias_controls.map(item => pick(item, input.lang)),
    timeline: {
      typical_weeks: blueprint.timeline.typical_weeks,
      phases: blueprint.timeline.phases.map(phase => ({
        phase: pick(phase.phase, input.lang),
        weeks: phase.weeks
      }))
    },
    links: blueprint.links,
    dataset: {
      name: corpus.name,
      version: corpus.version,
      license: corpus.license,
      blueprint_count: corpus.blueprint_count
    },
    compliance: COMPLIANCE
  };

  const markdown = [
    `# ${data.name} — protocol blueprint`,
    '',
    `- **Design family**: ${data.design_family}`,
    `- **Framework**: ${data.framework}`,
    `- **Reporting standard**: ${blueprint.reporting_standard.id} (${blueprint.reporting_standard.name})`,
    `- **Outcome type**: ${selectedOutcome ?? 'design default'}${selectedOutcome ? ` (${outcomeSupported ? 'supported' : 'not in the curated set; default methods shown'})` : ''}`,
    '',
    '## PICO / PECO / CARE elements',
    ...Object.entries(elements).map(([key, value]) => `- **${key}**: ${value}`),
    '',
    '## Recommended statistical methods',
    data.statistical_methods,
    '',
    '## Sample size',
    `- **Entry**: ${data.sample_size.entry}`,
    `- **Formula hint**: ${data.sample_size.formula_hint}`,
    '',
    '## Key bias controls',
    ...data.bias_controls.map(item => `- ${item}`),
    '',
    `## Submission timeline (~${data.timeline.typical_weeks} weeks)`,
    ...data.timeline.phases.map(phase => `- ${phase.phase}: ${phase.weeks} weeks`),
    '',
    `**Tool pages**: [中文](${data.links.tool_zh}) · [English](${data.links.tool_en})`,
    `**Guideline pages**: [中文](${data.links.guideline_zh}) · [English](${data.links.guideline_en})`,
    '',
    `_${COMPLIANCE}_`
  ].join('\n');

  return { data, markdown };
}
