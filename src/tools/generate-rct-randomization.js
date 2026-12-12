import { z } from 'zod';
import { roundDeep } from '../lib/clinicalstats.js';
import { consortDescription, generateAllocation } from '../lib/randomization.js';

export const name = 'generate_rct_randomization';
export const title = 'Reproducible RCT randomization with SHA-256 audit digest';

export const description = 'Generate a reproducible randomised-controlled-trial allocation sequence with simple, permuted-block or stratified permuted-block randomization. The deterministic mulberry32 generator is seeded, so the same specification always reproduces the same sequence, and the canonical allocation CSV is hashed with SHA-256 as a tamper-evident audit digest. Returns the full allocation list, per-arm and per-stratum balance counts, block-size distribution, a CONSORT-style methods paragraph draft and the audit hash. Research-methodology teaching and protocol-planning support only; a real trial must follow GCP, a validated randomization system and independent statistician double-checking. It does not make treatment decisions and does not store patient identifiers.';

export const inputSchema = z.object({
  method: z.enum(['simple', 'block', 'stratified'])
    .describe('Randomization method: independent ratio-weighted draws, permuted blocks, or permuted blocks within strata.'),
  arms: z.array(z.string().min(1).max(40)).min(2).max(6)
    .describe('Arm labels in allocation order, for example ["Treatment", "Control"].'),
  ratio: z.array(z.number().int().min(1).max(10)).min(2).max(6)
    .describe('Allocation ratio with one positive integer per arm, for example [1, 1] or [2, 1].'),
  n: z.number().int().min(2).max(2000)
    .describe('Total number of participants (capped at 2,000 to keep responses bounded). For stratified randomization the total is split evenly across strata with any remainder assigned in stratum order.'),
  block_sizes: z.array(z.number().int().min(2).max(40)).max(6).optional()
    .describe('Permitted block sizes for block and stratified methods; each must be a multiple of the ratio sum. Defaults to twice and four times the ratio sum.'),
  strata: z.record(z.array(z.union([z.string(), z.number()])).min(1).max(20)).optional()
    .describe('Stratification factors for the stratified method, for example {"center": ["C1", "C2"], "risk": ["low", "high"]}. Every combination becomes a stratum.'),
  seed: z.number().int().min(0).max(4294967295).default(20270101)
    .describe('Integer seed for the deterministic generator; the same seed reproduces the same allocation and digest.')
}).strict();

export const LINKS = {
  randomization_zh: 'https://jikeyan.cn/en/glossary/randomization/',
  randomization_en: 'https://global.jikeyan.cn/en/glossary/randomization/',
  stratified_zh: 'https://jikeyan.cn/en/glossary/stratified-randomization/',
  stratified_en: 'https://global.jikeyan.cn/en/glossary/stratified-randomization/',
  allocation_ratio_zh: 'https://jikeyan.cn/en/glossary/allocation-ratio/',
  allocation_ratio_en: 'https://global.jikeyan.cn/en/glossary/allocation-ratio/',
  consort_zh: 'https://jikeyan.cn/en/stats/consort-rct-reporting/',
  consort_en: 'https://global.jikeyan.cn/en/stats/consort-rct-reporting/',
  tools_zh: 'https://jikeyan.cn/tools/',
  tools_en: 'https://global.jikeyan.cn/en/tools/',
  github: 'https://github.com/871922384/clinical-trial-randomization-cli'
};

export const COMPLIANCE = '仅用于科研方法学教学与方案规划参考，不构成医疗诊断、治疗建议或受试者分配决策；正式试验请按 GCP、经验证的随机化系统与独立统计师双人核验执行。Research-methodology teaching and protocol planning only; a real trial must follow GCP, a validated randomization system and independent statistician double-checking. It is not medical diagnosis, treatment advice or a patient-level allocation decision.';

export function run(params) {
  const p = inputSchema.parse(params);
  if (p.arms.length !== p.ratio.length) throw new Error('arms and ratio must have the same length');
  const result = generateAllocation(p);
  const preview = result.allocation.slice(0, 20);
  const md = [
    '# Randomization plan',
    '',
    `- Method: **${result.method}**`,
    `- Seed: \`${result.seed}\``,
    `- Participants: **${result.n}**`,
    `- Arms: ${result.arms.join(', ')}`,
    `- Allocation ratio: ${result.ratio.join(':')}`,
    result.method === 'simple' ? '- Blocks: not applicable' : `- Block sizes used: ${result.block_sizes.join(', ')}`,
    `- SHA-256 of canonical CSV: \`${result.allocation_sha256}\``,
    '',
    '## Allocation balance',
    '',
    '| Arm | n | % |',
    '| --- | ---: | ---: |',
    ...result.arms.map(arm => `| ${arm} | ${result.balance.arm_counts[arm]} | ${(result.balance.arm_percent[arm] * 100).toFixed(1)}% |`),
    '',
    `Maximum minus minimum arm size: **${result.balance.max_minus_min}**.`,
    '',
    '## Allocation preview (first 20)',
    '',
    '| Subject | Stratum | Block | Arm |',
    '| --- | --- | --- | --- |',
    ...preview.map(row => `| ${row.subject_id} | ${row.stratum} | ${row.block} | ${row.arm} |`),
    '',
    '## CONSORT methods draft',
    '',
    consortDescription(result),
    '',
    '## Compliance',
    '',
    COMPLIANCE,
    '',
    'Links:',
    `- ${LINKS.randomization_zh}`,
    `- ${LINKS.stratified_zh}`,
    `- ${LINKS.consort_zh}`,
    `- ${LINKS.github}`
  ].join('\n');

  const data = {
    ...result,
    consort_methods_draft: consortDescription(result),
    compliance: COMPLIANCE,
    links: LINKS
  };
  return { data: roundDeep(data), markdown: md };
}
