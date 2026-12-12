import { z } from 'zod';
import {
  autoIsNormal,
  fisherExact2x2,
  iqr,
  kruskalWallis,
  mannWhitneyU,
  maxPairwiseSmd,
  mean,
  median,
  oneWayAnova,
  pearsonChi2,
  quantileType7,
  roundSig,
  sampleSd,
  smdBinary,
  smdContinuous,
  smdMulticategory,
  welchTTest
} from '../lib/clinicalstats.js';

export const name = 'generate_clinical_table1';
export const title = 'Clinical Table 1 generator with SMD and exact tests';

export const description = 'Generate a publication-ready "Table 1" baseline characteristics table from a tidy array of observations. Normally distributed continuous columns are summarised as Mean ± SD with a Welch t-test (2 groups) or one-way ANOVA F-test (3+ groups); skewed columns as Median [Q1, Q3] using R type-7 quantiles with a tie-corrected Mann-Whitney U (2 groups) or Kruskal-Wallis H (3+ groups); categorical columns as n (%) with Pearson chi-square, automatically switching to the two-sided Fisher exact test for a 2x2 table whose smallest expected count is below 5. Reports overall and per-group summaries, missing-value counts, continuous, binary and multi-category standardized mean differences (SMD), and renders Markdown or LaTeX booktabs. Research-methodology statistical typesetting only; it does not constitute medical diagnosis, treatment advice or storage of real patient PHI.';

const cell = z.union([z.number(), z.string(), z.boolean(), z.null()]);

export const inputSchema = z.object({
  rows: z.array(z.record(cell)).min(2).max(20000)
    .describe('Observations, one object per participant, each carrying the grouping field and the variable values (numbers or strings).'),
  group_field: z.string().min(1).max(80).default('group')
    .describe('Name of the grouping column (default "group"). Rows without it are pooled into a single group named "All".'),
  continuous: z.array(z.string().min(1).max(80)).max(100).optional()
    .describe('Column names to summarise as Mean ± SD with a parametric test. When no column list is supplied, numeric columns are auto-classified.'),
  nonnormal: z.array(z.string().min(1).max(80)).max(100).optional()
    .describe('Column names to summarise as Median [Q1, Q3] with a rank-based test.'),
  categorical: z.array(z.string().min(1).max(80)).max(100).optional()
    .describe('Column names to summarise as n (%) with a chi-square or Fisher exact test.'),
  include_smd: z.boolean().default(true)
    .describe('Include standardized mean differences (SMD) in the table and structured output.'),
  format: z.enum(['markdown', 'latex', 'both']).default('markdown')
    .describe('Rendered output: GitHub-flavoured Markdown, LaTeX booktabs, or both.')
}).strict();

export const LINKS = {
  phrases_zh: 'https://jikeyan.cn/phrases/baseline-table-one/',
  phrases_en: 'https://global.jikeyan.cn/en/phrases/baseline-table-one/',
  glossary_zh: 'https://jikeyan.cn/glossary/smd-hedges-g/',
  glossary_en: 'https://global.jikeyan.cn/en/glossary/smd-hedges-g/',
  tools_zh: 'https://jikeyan.cn/tools/',
  tools_en: 'https://global.jikeyan.cn/en/tools/',
  github: 'https://github.com/871922384/clinical-table1-baseline-cli'
};

export const COMPLIANCE = '仅用于科研统计排版与基线特征描述，不构成医疗诊断、治疗建议或真实患者 PHI 存储。Research-methodology statistical typesetting only; it does not constitute medical diagnosis or treatment advice and must not be used to store or transmit real patient PHI.';

const MISSING_TOKENS = new Set(['', 'na', 'n/a', 'nan', 'null', 'none', '.']);
const isMissing = value => value === null || value === undefined ||
  (typeof value === 'string' && MISSING_TOKENS.has(value.trim().toLowerCase()));

const asNumber = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
};

const groupKey = value => (value === null || value === undefined || value === '' ? 'All' : String(value));

const fmtNum = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : 'n/a');

export function formatP(p) {
  if (!Number.isFinite(p)) return 'n/a';
  return p < 0.001 ? '<0.001' : p.toFixed(3);
}

function meanSd(values) {
  const n = values.length;
  if (n === 0) return { n: 0, mean: null, sd: null, text: 'n/a' };
  const m = mean(values);
  const s = n > 1 ? sampleSd(values) : 0;
  return { n, mean: m, sd: s, text: `${fmtNum(m)} ± ${fmtNum(s)}` };
}

function medianIqr(values) {
  const n = values.length;
  if (n === 0) return { n: 0, median: null, q1: null, q3: null, text: 'n/a' };
  const [q1, q3] = iqr(values);
  const med = median(values);
  return { n, median: med, q1, q3, text: `${fmtNum(med)} [${fmtNum(q1)}, ${fmtNum(q3)}]` };
}

function escapeLatex(text) {
  return String(text).replace(/[\\&%$#_{}~^]/g, ch => ({
    '\\': '\\textbackslash{}',
    '&': '\\&',
    '%': '\\%',
    '$': '\\$',
    '#': '\\#',
    '_': '\\_',
    '{': '\\{',
    '}': '\\}',
    '~': '\\textasciitilde{}',
    '^': '\\textasciicircum{}'
  }[ch]));
}

export function run(params) {
  const p = inputSchema.parse(params);
  const { rows, group_field: groupField } = p;

  const groups = [];
  const grouped = new Map();
  for (const row of rows) {
    const key = groupKey(row[groupField]);
    if (!grouped.has(key)) {
      grouped.set(key, []);
      groups.push(key);
    }
    grouped.get(key).push(row);
  }
  const groupSizes = Object.fromEntries(groups.map(g => [g, grouped.get(g).length]));
  const nTotal = rows.length;

  const explicitlyTyped = (p.continuous?.length ?? 0) + (p.nonnormal?.length ?? 0) + (p.categorical?.length ?? 0) > 0;
  let continuous = p.continuous ?? [];
  let nonnormal = p.nonnormal ?? [];
  let categorical = p.categorical ?? [];

  if (!explicitlyTyped) {
    const candidates = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(k => k !== groupField);
    for (const key of candidates) {
      const numeric = rows.map(r => r[key]).filter(v => !isMissing(v)).map(asNumber);
      const allNumeric = numeric.length > 0 && numeric.every(v => v !== null);
      if (allNumeric) {
        if (autoIsNormal(numeric)) continuous.push(key);
        else nonnormal.push(key);
      } else {
        categorical.push(key);
      }
    }
  }

  const duplicate = [...continuous, ...nonnormal, ...categorical]
    .filter((key, i, arr) => arr.indexOf(key) !== i);
  if (duplicate.length) throw new Error(`A column was classified more than once: ${[...new Set(duplicate)].join(', ')}`);
  const declared = new Set([...continuous, ...nonnormal, ...categorical]);
  if (declared.size === 0) throw new Error('No analysable columns found: pass continuous, nonnormal or categorical');
  for (const key of declared) {
    if (key === groupField) throw new Error(`The grouping column "${groupField}" cannot also be a variable`);
    if (!rows.some(r => Object.prototype.hasOwnProperty.call(r, key))) {
      throw new Error(`Column "${key}" is not present in any row`);
    }
  }

  const tableRows = [];
  const testSummaries = [];

  const pushRow = row => tableRows.push(row);

  const numericColumn = (key, kind) => {
    const allValues = rows.map(r => r[key]).filter(v => !isMissing(v)).map(asNumber).filter(v => v !== null);
    const perGroup = groups.map(g => {
      const values = grouped.get(g).map(r => r[key]).filter(v => !isMissing(v)).map(asNumber).filter(v => v !== null);
      const missing = grouped.get(g).length - values.length;
      return { group: g, values, missing, summary: kind === 'continuous' ? meanSd(values) : medianIqr(values) };
    });
    const overallValues = allValues;
    const overallMissing = nTotal - overallValues.length;

    let test = { test: 'Not computed', statistic: null, df: null, p_value: null };
    const usable = perGroup.filter(g => g.values.length >= (kind === 'continuous' ? 2 : 1));
    if (usable.length === 2) {
      try {
        test = kind === 'continuous'
          ? welchTTest(usable[0].values, usable[1].values)
          : mannWhitneyU(usable[0].values, usable[1].values);
      } catch (error) {
        test = { test: 'Not computed', statistic: null, df: null, p_value: null, note: error.message };
      }
    } else if (usable.length >= 3) {
      try {
        test = kind === 'continuous'
          ? oneWayAnova(usable.map(g => g.values))
          : kruskalWallis(usable.map(g => g.values));
      } catch (error) {
        test = { test: 'Not computed', statistic: null, df: null, p_value: null, note: error.message };
      }
    }

    let smd = null;
    if (p.include_smd) {
      const moments = perGroup.map(g => ({
        mean: mean(g.values),
        sd: g.values.length > 1 ? sampleSd(g.values) : 0,
        n: g.values.length
      })).filter(g => g.n > 0);
      smd = moments.length >= 2 ? maxPairwiseSmd('continuous', moments) : null;
    }

    testSummaries.push({
      variable: key,
      type: kind,
      test: test.test,
      statistic: roundSig(test.statistic),
      df: roundSig(test.df),
      p_value: roundSig(test.p_value)
    });

    pushRow({
      variable: key,
      label: key,
      type: kind,
      level: null,
      overall: {
        text: kind === 'continuous' ? meanSd(overallValues).text : medianIqr(overallValues).text,
        n: overallValues.length,
        missing: overallMissing
      },
      by_group: Object.fromEntries(perGroup.map(g => [g.group, {
        text: g.summary.text,
        n: g.summary.n,
        missing: g.missing
      }])),
      p_value: roundSig(test.p_value),
      p_text: formatP(test.p_value),
      test: test.test,
      statistic: roundSig(test.statistic),
      df: roundSig(test.df),
      smd: roundSig(smd)
    });
  };

  const categoricalColumn = key => {
    const values = rows.map(r => r[key]).filter(v => !isMissing(v)).map(v => String(v));
    const levels = [];
    for (const v of values) if (!levels.includes(v)) levels.push(v);
    const overallTotal = values.length;
    const overallMissing = nTotal - overallTotal;
    const perGroupValues = Object.fromEntries(groups.map(g => [
      g,
      grouped.get(g).map(r => r[key]).filter(v => !isMissing(v)).map(v => String(v))
    ]));
    const perGroupMissing = Object.fromEntries(groups.map(g => [g, grouped.get(g).length - perGroupValues[g].length]));

    const table = levels.map(level => groups.map(g => perGroupValues[g].filter(v => v === level).length));
    const k = levels.length;
    let test = { test: 'Not computed', statistic: null, df: null, p_value: null };
    if (k >= 2 && groups.length >= 2) {
      try {
        const chi = pearsonChi2(table);
        const is2x2 = k === 2 && groups.length === 2;
        if (is2x2 && Number.isFinite(chi.min_expected) && chi.min_expected < 5) {
          test = fisherExact2x2(table);
        } else {
          test = chi;
        }
      } catch (error) {
        test = { test: 'Not computed', statistic: null, df: null, p_value: null, note: error.message };
      }
    }

    let smd = null;
    if (p.include_smd && groups.length >= 2) {
      if (k === 2) {
        const props = groups.map(g => (overallTotal > 0 ? perGroupValues[g].filter(v => v === levels[0]).length / perGroupValues[g].length : 0));
        smd = smdBinary(props[0], props[1]);
      } else if (k > 2) {
        const counts = groups.map(g => levels.map(level => perGroupValues[g].filter(v => v === level).length));
        smd = smdMulticategory(counts[0], counts[1]);
      }
    }

    testSummaries.push({
      variable: key,
      type: 'categorical',
      test: test.test,
      statistic: roundSig(test.statistic),
      df: roundSig(test.df),
      p_value: roundSig(test.p_value)
    });

    pushRow({
      variable: key,
      label: key,
      type: 'categorical',
      level: null,
      overall: { text: `n = ${overallTotal}`, n: overallTotal, missing: overallMissing },
      by_group: Object.fromEntries(groups.map(g => [g, { text: `n = ${perGroupValues[g].length}`, n: perGroupValues[g].length, missing: perGroupMissing[g] }])),
      p_value: roundSig(test.p_value),
      p_text: formatP(test.p_value),
      test: test.test,
      statistic: roundSig(test.statistic),
      df: roundSig(test.df),
      smd: roundSig(smd)
    });

    for (const level of levels) {
      const overallCount = values.filter(v => v === level).length;
      const overallPct = overallTotal > 0 ? (100 * overallCount) / overallTotal : 0;
      const byGroup = {};
      for (const g of groups) {
        const n = perGroupValues[g].length;
        const count = perGroupValues[g].filter(v => v === level).length;
        const pct = n > 0 ? (100 * count) / n : 0;
        byGroup[g] = { count, n, pct, text: `${count} (${pct.toFixed(1)}%)`, missing: 0 };
      }
      pushRow({
        variable: key,
        label: level,
        type: 'level',
        level,
        overall: { text: `${overallCount} (${overallPct.toFixed(1)}%)`, n: overallCount, missing: overallMissing },
        by_group: byGroup,
        p_value: null,
        p_text: '',
        test: null,
        statistic: null,
        df: null,
        smd: null
      });
    }
  };

  for (const key of continuous) numericColumn(key, 'continuous');
  for (const key of nonnormal) numericColumn(key, 'nonnormal');
  for (const key of categorical) categoricalColumn(key);

  const columns = ['Characteristic', `Overall (N = ${nTotal})`, ...groups.map(g => `${g} (n = ${groupSizes[g]})`), 'P value'];
  if (p.include_smd) columns.push('SMD');

  const mdCell = text => String(text).replace(/\|/g, '\\|');
  const mdLines = [
    `# Table 1. Baseline characteristics (N = ${nTotal})`,
    '',
    `| ${columns.map(mdCell).join(' | ')} |`,
    `|${['---', ...groups.map(() => '---:'), '---:', ...(p.include_smd ? ['---:'] : [])].join('|')}|`
  ];
  for (const row of tableRows) {
    const cells = [
      row.type === 'level' ? `  ${row.label}` : row.label,
      row.overall.text,
      ...groups.map(g => row.by_group[g]?.text ?? 'n/a'),
      row.p_text
    ];
    if (p.include_smd) cells.push(row.smd === null ? '' : row.smd.toFixed(3));
    mdLines.push(`| ${cells.map(mdCell).join(' | ')} |`);
  }
  mdLines.push('');
  mdLines.push(`Tests: ${testSummaries.map(t => `${t.variable} — ${t.test}${Number.isFinite(t.p_value) ? `, p = ${formatP(t.p_value)}` : ''}`).join('; ')}.`);
  mdLines.push('');
  mdLines.push(`Links: ${LINKS.phrases_zh} · ${LINKS.phrases_en} · ${LINKS.github}`);
  mdLines.push('');
  mdLines.push(`_${COMPLIANCE}_`);

  const align = ['l', ...groups.map(() => 'r'), 'r', ...(p.include_smd ? ['r'] : [])].join('');
  const latexLines = [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{Baseline characteristics (N = ${nTotal})}`,
    `\\begin{tabular}{${align}}`,
    '\\toprule',
    `${columns.map(escapeLatex).join(' & ')} \\\\`,
    '\\midrule'
  ];
  for (const row of tableRows) {
    const cells = [
      row.type === 'level' ? `\\quad ${escapeLatex(row.label)}` : escapeLatex(row.label),
      escapeLatex(row.overall.text),
      ...groups.map(g => escapeLatex(row.by_group[g]?.text ?? 'n/a')),
      escapeLatex(row.p_text)
    ];
    if (p.include_smd) cells.push(row.smd === null ? '' : row.smd.toFixed(3));
    latexLines.push(`${cells.join(' & ')} \\\\`);
  }
  latexLines.push('\\bottomrule');
  latexLines.push('\\end{tabular}');
  latexLines.push('\\end{table}');

  const data = {
    tool: name,
    table: {
      title: `Baseline characteristics (N = ${nTotal})`,
      group_field: groupField,
      n_total: nTotal,
      groups: groups.map(g => ({ name: g, n: groupSizes[g] })),
      columns,
      include_smd: p.include_smd,
      rows: tableRows.map(row => ({
        ...row,
        overall: { ...row.overall },
        by_group: Object.fromEntries(Object.entries(row.by_group).map(([g, v]) => [g, { ...v }]))
      }))
    },
    tests: testSummaries,
    format: p.format,
    markdown: p.format === 'latex' ? null : mdLines.join('\n'),
    latex: p.format === 'markdown' ? null : latexLines.join('\n'),
    links: LINKS,
    compliance: COMPLIANCE
  };

  return { data, markdown: mdLines.join('\n') };
}

export const __testing = {
  meanSd, medianIqr, quantileType7, asNumber, groupKey, escapeLatex
};
