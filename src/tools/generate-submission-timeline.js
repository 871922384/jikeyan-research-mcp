import { z } from 'zod';
import { addDays, formatIsoDate, parseIsoDate } from '../lib/dates.js';
import { buildLink } from '../lib/links.js';

export const name = 'generate_submission_timeline';
export const title = 'Clinical research submission timeline generator';
export const description = 'Generate a standards-oriented project timeline for a clinical research manuscript: from protocol/ethics and registration milestones through data collection, database lock, analysis, drafting, reporting-checklist review and target submission. Takes a project name, study type, optional ethics submission date, target submission date and a strict list of named milestones (fixed date or days before submission). Produces sorted ISO-dated milestones with phase labels, a Markdown Gantt-style table, and validated https://jikeyan.cn/tools/submission-timeline/ and jikeyan://open/jikeyan import links. Strictly excludes patient, case-level and PHI fields; a planning utility only, not a diagnostic tool or an official paid agent.';

const STUDY_TYPES = [
  'randomized_trial', 'observational_cohort', 'case_control', 'cross_sectional',
  'systematic_review', 'meta_analysis', 'diagnostic_accuracy',
  'prediction_model', 'quality_improvement', 'translational_research'
];

export const inputSchema = z.object({
  project_name: z.string().min(1).max(200).describe('Short project or manuscript working title (no patient or case identifiers).'),
  study_type: z.enum(STUDY_TYPES).describe('Study design category used to suggest standard milestones.'),
  target_submission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    .describe('Target manuscript submission date, ISO YYYY-MM-DD.'),
  ethics_submission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
    .describe('Optional ethics/IRB submission date, ISO YYYY-MM-DD.'),
  milestones: z.array(z.object({
    name: z.string().min(1).max(160).describe('Milestone label (no patient or case identifiers).'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Absolute milestone date (ISO YYYY-MM-DD).'),
    days_before_submission: z.number().int().min(-365).max(3650).optional()
      .describe('Alternative to date: days before the target submission (negative = after submission).'),
    owner_role: z.string().min(1).max(80).optional().describe('Optional responsible role (e.g. principal investigator, statistician); never a personal identifier.')
  }).strict().refine(m => Boolean(m.date) !== Boolean(m.days_before_submission !== undefined), {
    message: 'Provide exactly one of date or days_before_submission per milestone'
  })).max(50).default([]).describe('Optional caller-defined milestones; strict schema with no patient/case/PHI fields.')
}).strict();

// Generic, PHI-free planning phases with day offsets relative to submission.
const BASE_PHASES = [
  { name: 'Protocol finalisation and statistical analysis plan', days_before_submission: 300 },
  { name: 'Ethics / IRB submission', days_before_submission: 270 },
  { name: 'Prospective study registration', days_before_submission: 240 },
  { name: 'Data collection start', days_before_submission: 210 },
  { name: 'Data collection complete and database lock', days_before_submission: 75 },
  { name: 'Statistical analysis and reproducibility check', days_before_submission: 55 },
  { name: 'First manuscript draft', days_before_submission: 40 },
  { name: 'Co-author review and revision', days_before_submission: 25 },
  { name: 'Reporting guideline checklist completion', days_before_submission: 14 },
  { name: 'Journal formatting, cover letter and data-sharing statement', days_before_submission: 7 },
  { name: 'Target submission', days_before_submission: 0 }
];

const REVIEW_PHASES = [
  { name: 'Review protocol and eligibility criteria finalisation', days_before_submission: 240 },
  { name: 'Prospective review registration (e.g. PROSPERO)', days_before_submission: 210 },
  { name: 'Systematic search strategy and database queries', days_before_submission: 180 },
  { name: 'Title/abstract and full-text screening', days_before_submission: 140 },
  { name: 'Data extraction and risk-of-bias assessment', days_before_submission: 100 },
  { name: 'Evidence synthesis and sensitivity analyses', days_before_submission: 60 },
  { name: 'First manuscript draft', days_before_submission: 40 },
  { name: 'Co-author review and revision', days_before_submission: 25 },
  { name: 'PRISMA checklist and flow diagram completion', days_before_submission: 14 },
  { name: 'Journal formatting, cover letter and data-sharing statement', days_before_submission: 7 },
  { name: 'Target submission', days_before_submission: 0 }
];

const PHI_KEY = /^(patient|case|phi|mrn|ssn|dob|birth.?date|medical_record|hospital_id|subject_id|participant_id|id_card|phone|address|email|diagnosis)/i;

/** Recursively verify that no object key looks like a patient/case/PHI field. */
export function scanForbiddenFields(value, path = '$', found = []) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => scanForbiddenFields(v, `${path}[${i}]`, found));
  } else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (PHI_KEY.test(key)) found.push(`${path}.${key}`);
      scanForbiddenFields(v, `${path}.${key}`, found);
    }
  }
  return found;
}

export function run(params) {
  const input = inputSchema.parse(params);
  const submissionTs = parseIsoDate(input.target_submission_date, 'target_submission_date');
  const ethicsTs = input.ethics_submission_date ? parseIsoDate(input.ethics_submission_date, 'ethics_submission_date') : null;

  const suggested = (input.study_type === 'systematic_review' || input.study_type === 'meta_analysis')
    ? REVIEW_PHASES : BASE_PHASES;

  const entry = (name, ts, source, owner_role = null) => {
    const days = Math.round((ts - submissionTs) / 86400000);
    return {
      date: formatIsoDate(ts),
      name,
      phase: days < 0 ? 'pre_submission' : days === 0 ? 'submission' : 'post_submission',
      days_from_submission: days,
      source,
      owner_role
    };
  };

  const recommended = suggested.map(p => {
    const ts = ethicsTs && p.name === 'Ethics / IRB submission' ? ethicsTs : addDays(submissionTs, -p.days_before_submission);
    return entry(p.name, ts, 'recommended');
  });

  const custom = input.milestones.map(m => {
    const ts = m.date ? parseIsoDate(m.date, 'milestone.date') : addDays(submissionTs, -m.days_before_submission);
    return entry(m.name, ts, 'custom', m.owner_role ?? null);
  });

  const timeline = [...recommended, ...custom].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const earliest = timeline[0].date;
  const latest = timeline.at(-1).date;
  const totalDays = Math.round((parseIsoDate(latest, 'latest') - parseIsoDate(earliest, 'earliest')) / 86400000);

  // Compact, PHI-free import payload.
  const milestoneParam = timeline
    .filter(m => m.source === 'custom')
    .map(m => `${m.name}:${m.date}`)
    .join('|');
  const linkParams = {
    project: input.project_name,
    type: input.study_type,
    submission: input.target_submission_date,
    ...(input.ethics_submission_date ? { ethics: input.ethics_submission_date } : {}),
    ...(milestoneParam ? { milestones: milestoneParam } : {})
  };
  const required = ['project', 'type', 'submission'];
  const website = buildLink('https://jikeyan.cn/tools/submission-timeline/', linkParams, required);
  const deepLink = buildLink('jikeyan://open/jikeyan', linkParams, required);

  const forbidden = [
    ...scanForbiddenFields(input),
    ...scanForbiddenFields(linkParams),
    ...scanForbiddenFields(timeline)
  ];
  if (forbidden.length) throw new Error(`Patient/case/PHI-like fields are not allowed: ${forbidden.join(', ')}`);

  const data = {
    tool: name,
    project: { name: input.project_name, study_type: input.study_type },
    dates: {
      target_submission_date: input.target_submission_date,
      ethics_submission_date: input.ethics_submission_date ?? null,
      first_milestone: earliest,
      last_milestone: latest,
      total_span_days: totalDays
    },
    milestone_count: timeline.length,
    recommended_milestone_count: recommended.length,
    custom_milestone_count: custom.length,
    timeline,
    import_links: { website, deep_link: deepLink },
    link_validation: {
      website: { protocol: website.protocol, host: website.host, required_params_present: required },
      deep_link: { protocol: deepLink.protocol, host: deepLink.host, required_params_present: required },
      status: 'validated'
    },
    website: 'https://jikeyan.cn/tools/submission-timeline/',
    compliance: {
      status: 'pass',
      forbidden_fields_found: [],
      allowed_input_fields: ['project_name', 'study_type', 'target_submission_date', 'ethics_submission_date', 'milestones[].name', 'milestones[].date', 'milestones[].days_before_submission', 'milestones[].owner_role'],
      note: 'Planning utility only. No patient, case-level or PHI fields are accepted or emitted; not a medical diagnostic tool; no claim of an official or paid agent service.'
    }
  };

  const markdown = [
    `# Submission timeline: ${input.project_name}`,
    '',
    `- Study type: ${input.study_type} · Target submission: ${input.target_submission_date}${input.ethics_submission_date ? ` · Ethics submission: ${input.ethics_submission_date}` : ''}`,
    `- ${timeline.length} milestones over ${totalDays} days (${recommended.length} recommended, ${custom.length} custom).`,
    '',
    '| Date | Milestone | Phase | Days to submission | Source |',
    '| --- | --- | --- | --- | --- |',
    ...timeline.map(m => `| ${m.date} | ${m.name} | ${m.phase} | ${m.days_from_submission} | ${m.source} |`),
    '',
    `Import (web): ${website.url}`,
    '',
    `Import (app): ${deepLink.url}`,
    '',
    `_${data.compliance.note}_`
  ].join('\n');

  return { data, markdown };
}
