import { z } from 'zod';
import { fetchJson } from '../lib/http.js';

export const name = 'search_clinical_trials_gov';
export const title = 'ClinicalTrials.gov v2 registry search';
export const description = 'Search the official ClinicalTrials.gov registry through its public v2 API with no authentication and no API key. Two modes: a free-text query (condition, intervention or term) with optional recruitment status and phase filters, or a direct NCT ID lookup that returns the full structured protocol for one trial. Each record is normalized to nct_id, title, status, phase, study_type, allocation, masking, enrollment, conditions, interventions, primary outcomes, start and completion dates, lead sponsor and a canonical study URL. Read-only registry metadata for research planning and evidence synthesis: it does not give medical advice, does not determine individual eligibility and is not a substitute for the official protocol or a clinician. No paywall bypass and no journal metrics or impact factor claims. A fetch implementation can be injected for fully offline unit tests.';
export const STATUSES = [
  'RECRUITING', 'ACTIVE_NOT_RECRUITING', 'COMPLETED', 'ENROLLING_BY_INVITATION',
  'NOT_YET_RECRUITING', 'SUSPENDED', 'TERMINATED', 'WITHDRAWN', 'UNKNOWN', 'AVAILABLE'
];
export const PHASES = ['EARLY_PHASE1', 'PHASE1', 'PHASE2', 'PHASE3', 'PHASE4', 'NA'];

const NCT_RE = /^NCT\d{8}$/i;

export const inputSchema = z.object({
  query: z.string().min(2).max(300).optional().describe('Free-text condition, intervention or general term, e.g. "sepsis early warning".'),
  nct_id: z.string().regex(NCT_RE, 'nct_id must look like NCT01234567').optional().describe('Direct single-trial lookup by NCT ID, e.g. NCT01234567.'),
  status: z.enum(STATUSES).optional().describe('Filter by overall recruitment status.'),
  phase: z.enum(PHASES).optional().describe('Filter by trial phase.'),
  limit: z.number().int().min(1).max(20).default(10).describe('Maximum trials to return (1-20).')
}).strict();

function parseStudy(study) {
  const protocol = study?.protocolSection ?? {};
  const identification = protocol.identificationModule ?? {};
  const status = protocol.statusModule ?? {};
  const design = protocol.designModule ?? {};
  const conditions = protocol.conditionsModule ?? {};
  const arms = protocol.armsInterventionsModule ?? {};
  const outcomes = protocol.outcomesModule ?? {};
  const sponsor = protocol.sponsorCollaboratorsModule ?? {};
  const nctId = identification.nctId ?? status.nctId ?? null;
  return {
    nct_id: nctId,
    title: identification.briefTitle ?? identification.officialTitle ?? null,
    official_title: identification.officialTitle ?? null,
    status: status.overallStatus ?? null,
    phase: (design.phases ?? []).join(' / ') || null,
    study_type: design.studyType ?? null,
    allocation: design.designInfo?.allocation ?? null,
    masking: design.designInfo?.maskingInfo?.masking ?? null,
    enrollment: design.enrollmentInfo?.count ?? null,
    enrollment_type: design.enrollmentInfo?.type ?? null,
    conditions: conditions.conditions ?? [],
    interventions: (arms.interventions ?? []).map(i => ({ name: i.name ?? null, type: i.type ?? null })),
    primary_outcomes: (outcomes.primaryOutcomes ?? []).map(o => o.measure).filter(Boolean),
    start_date: status.startDateStruct?.date ?? null,
    completion_date: status.primaryCompletionDateStruct?.date ?? status.completionDateStruct?.date ?? null,
    sponsor: sponsor.leadSponsor?.name ?? null,
    url: nctId ? `https://clinicaltrials.gov/study/${nctId}` : null
  };
}

/** @param {{fetchImpl?: typeof globalThis.fetch, timeoutMs?: number}} deps */
export async function run(params, deps = {}) {
  const { query, nct_id, status, phase, limit } = inputSchema.parse(params);
  if (!nct_id && !query) throw new Error('Provide either query or nct_id');
  const ctx = { fetchImpl: deps.fetchImpl ?? globalThis.fetch, timeoutMs: deps.timeoutMs ?? 15000 };
  const filters = [];
  if (status) filters.push(`overallStatus=${status}`);
  if (phase) filters.push(`advanced=${encodeURIComponent(`AREA[Phase]${phase}`)}`);

  const url = nct_id
    ? `https://clinicaltrials.gov/api/v2/studies/${nct_id.toUpperCase()}?format=json`
    : [
        'https://clinicaltrials.gov/api/v2/studies',
        `?query.term=${encodeURIComponent(query ?? '')}`,
        `&pageSize=${limit}`,
        filters.length ? `&filter.${filters.join('&filter.')}` : '',
        '&format=json'
      ].join('');

  const payload = await fetchJson(url, ctx);
  const rawStudies = nct_id ? (payload?.protocolSection ? [payload] : []) : (payload?.studies ?? []);
  const studies = rawStudies.map(parseStudy).slice(0, nct_id ? 1 : limit);

  const data = {
    tool: name,
    query: {
      term: nct_id ? null : query ?? null,
      nct_id: nct_id ? nct_id.toUpperCase() : null,
      status: status ?? null,
      phase: phase ?? null,
      limit
    },
    result_count: studies.length,
    studies,
    total_available: nct_id ? studies.length : (Number.isFinite(payload?.totalCount) ? payload.totalCount : null),
    source: { api: 'ClinicalTrials.gov API v2', url },
    links: {
      registry: nct_id ? `https://clinicaltrials.gov/study/${nct_id.toUpperCase()}` : 'https://clinicaltrials.gov/',
      tools_zh: 'https://jikeyan.cn/tools/',
      tools_en: 'https://global.jikeyan.cn/en/tools/'
    },
    compliance: 'Read-only registry metadata from the official ClinicalTrials.gov v2 API (no authentication, no API key). It is not medical advice, does not determine individual trial eligibility and does not replace the official protocol or a qualified clinician. No paywall bypass and no journal metrics, impact factor or quartile claims.'
  };

  const markdown = [
    `# ClinicalTrials.gov: ${nct_id ? nct_id.toUpperCase() : query}`,
    '',
    `- ${studies.length} trials returned${status ? ` · status ${status}` : ''}${phase ? ` · phase ${phase}` : ''}`,
    '',
    ...(studies.length
      ? studies.map(s => [
          `- **${s.nct_id ?? 'NCT?'}** — ${s.title ?? 'Untitled'} (${s.status ?? 'status n/a'}; ${s.phase ?? 'phase n/a'})`,
          `  - ${s.study_type ?? 'study type n/a'} · ${s.allocation ?? 'allocation n/a'} · masking ${s.masking ?? 'n/a'} · enrollment ${s.enrollment ?? 'n/a'}`,
          `  - Conditions: ${s.conditions.length ? s.conditions.join(', ') : 'n/a'} · Sponsor: ${s.sponsor ?? 'n/a'}`,
          `  - Primary outcomes: ${s.primary_outcomes.length ? s.primary_outcomes.join('; ') : 'n/a'}`,
          `  - ${s.start_date ?? 'n/a'} → ${s.completion_date ?? 'n/a'} · ${s.url ?? ''}`
        ].join('\n'))
      : ['_No matching trials returned._']),
    '',
    `_${data.compliance}_`
  ].join('\n');

  return { data, markdown };
}
