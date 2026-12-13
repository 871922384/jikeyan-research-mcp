# jikeyan-research-mcp

An **MIT-licensed, no-authentication, install-and-run MCP server** plus **eight open structured datasets** for clinical researchers, clinicians, nurses and AI agents.

44 production-quality MCP tools, pure ESM JavaScript, Node.js >= 20, only two runtime dependencies (`@modelcontextprotocol/sdk`, `zod`). **No API keys, no telemetry, no account, no `.env` required** — every tool works zero-auth out of the box. Optional **Academic BYOK** lets you bring your own free academic API keys from local environment variables for up to 10× throughput, Semantic Scholar TLDR/citation enrichment and Unpaywall legal open-access resolution. An explicit-opt-in **Jikeyan Hosted Tool API** pilot adds seven paid-pilot tools (four reference-check plus three manuscript-review) that stay dormant until you set `JIKEYAN_TOOL_API_KEY`.

```bash
npm install
npm test
node bin/jikeyan-research-mcp.js     # MCP stdio server, ready for any MCP client
```

Install straight from GitHub with no clone and no registry account:

```bash
npx -y github:871922384/jikeyan-research-mcp
```

Every tool returns **structured JSON** (`structuredContent` plus a JSON text block) **and** a **Markdown summary**, with `zod`-validated arguments and English descriptions so international agents can auto-select them.

* Repository: <https://github.com/871922384/jikeyan-research-mcp>
* Glama MCP Server Listing: <https://glama.ai/mcp/servers/871922384/jikeyan-research-mcp>
* Chinese tools portal: <https://jikeyan.cn/tools/>
* English tools portal: <https://global.jikeyan.cn/en/tools/>

## Try Online on Glama

You can inspect this server on [Glama (`jikeyan-research-mcp`)](https://glama.ai/mcp/servers/871922384/jikeyan-research-mcp) before installing it locally:

- Browse all 44 tool definitions and inspect the Tool Definition Quality Score (TDQS)
- Test the server online directly in your browser using [MCP Inspector](https://glama.ai/mcp/inspector)

[![jikeyan-research-mcp MCP server](https://glama.ai/mcp/servers/871922384/jikeyan-research-mcp/badge)](https://glama.ai/mcp/servers/871922384/jikeyan-research-mcp)

---

## Quick start (one-click client configuration)

All clients below use the same stdio command. No environment variables or secrets are needed; the optional BYOK keys are shown further below.

**Claude Desktop** — `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "npx",
      "args": ["-y", "jikeyan-research-mcp"]
    }
  }
}
```

**Cursor** — `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "npx",
      "args": ["-y", "jikeyan-research-mcp"]
    }
  }
}
```

**Windsurf** — `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "npx",
      "args": ["-y", "jikeyan-research-mcp"]
    }
  }
}
```

**Cline** (VS Code extension) — `cline_mcp_settings.json`:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "npx",
      "args": ["-y", "jikeyan-research-mcp"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

**OpenCode** — `opencode.json`:

```json
{
  "mcp": {
    "jikeyan-research-mcp": {
      "type": "local",
      "command": ["npx", "-y", "jikeyan-research-mcp"],
      "enabled": true
    }
  }
}
```

Local checkout instead of npm:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/jikeyan-research-mcp/bin/jikeyan-research-mcp.js"]
    }
  }
}
```

---

## Unlock 10× Speed with Your Own Free Academic Keys (Optional BYOK)

The server is **100% zero-auth by default**: every tool, dataset and test works with an empty environment. If you want more throughput and richer results, you can supply your own **free** academic API keys. All seven channels are strictly optional, read only from your local process environment, never stored by this project, never logged, and **never sent to Jikeyan servers**. Tool responses expose only boolean `configured: true/false` flags — never a key value or e-mail address.

| Environment variable | What it unlocks | Official free registration |
| --- | --- | --- |
| `OPENALEX_API_KEY` | Higher OpenAlex throughput (sent as `api_key=...` on OpenAlex requests) | <https://openalex.org/settings/api> |
| `OPENALEX_MAILTO` | Polite-pool contact address for OpenAlex (`mailto=...`) | <https://openalex.org/settings/api> |
| `NCBI_API_KEY` | Raises NCBI E-utilities from 3 to 10 requests per second | <https://www.ncbi.nlm.nih.gov/account/settings/> |
| `NCBI_EMAIL` | Contact e-mail sent alongside NCBI E-utilities requests | <https://www.ncbi.nlm.nih.gov/account/settings/> |
| `SEMANTIC_SCHOLAR_API_KEY` | Adds the Semantic Scholar Graph API source with **TLDR summaries and citation counts** (`x-api-key` header) | <https://www.semanticscholar.org/product/api#api-key-form> |
| `UNPAYWALL_EMAIL` | Enables **Unpaywall v2** legal open-access PDF/landing-page resolution for DOIs | <https://unpaywall.org/products/api> |
| `CROSSREF_MAILTO` | Upgrades the Crossref `User-Agent` to the polite pool `JikeyanResearchMCP/2.3.0 (mailto:...)` | <https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/> |

Add only the keys you want to your MCP client configuration:

```json
{
  "mcpServers": {
    "jikeyan-research-mcp": {
      "command": "npx",
      "args": ["-y", "jikeyan-research-mcp"],
      "env": {
        "OPENALEX_API_KEY": "your-free-openalex-key",
        "CROSSREF_MAILTO": "you@your-institution.example",
        "UNPAYWALL_EMAIL": "you@your-institution.example",
        "SEMANTIC_SCHOLAR_API_KEY": "your-free-semantic-scholar-key"
      }
    }
  }
}
```

Then ask your agent to call **`get_academic_byok_status`** — a zero-network diagnostic that reports which channels are active, the resulting rate-limit tier and the registration link for anything still missing. With no keys configured it simply returns the zero-auth tier; with keys it confirms activation without ever echoing the values.

---

## Optional Jikeyan Hosted Tool API pilot (explicit opt-in)

Seven hosted tools are **off by default** and never contact the network unless you set `JIKEYAN_TOOL_API_KEY`. They talk to the Jikeyan Hosted Tool API (`JIKEYAN_API_BASE_URL`, default `https://api.jikeyan.cn`) and are the only tools that can spend prepaid points.

| Environment variable | What it unlocks |
| --- | --- |
| `JIKEYAN_TOOL_API_KEY` | Opts in to the hosted pilot; sent only as an `Authorization` header, never in a URL |
| `JIKEYAN_API_BASE_URL` | Optional API origin override (default `https://api.jikeyan.cn`) |

### Reference-check tools

| Tool | Cost | What it does |
| --- | --- | --- |
| `quote_hosted_reference_check` | **Free** | Prices a batch of references and returns `quote_id`, `checkable_count`, `duplicate_count`, `max_points` and `expires_at` as a dry run that spends zero points |
| `run_hosted_reference_check` | Points | Starts a job and requires `quote_id`, `max_points` and `confirm_spend: true`; a UUID `Idempotency-Key` is generated automatically so a retry cannot double-charge |
| `get_hosted_reference_check_job` | **Free** | Reads job status, numeric progress, points spent, per-reference results and the CSV/JSON evidence links |
| `get_hosted_tool_credits` | **Free** | Reads available, frozen and total points plus the per-key limits |

### Manuscript-review pilot tools

| Tool | Cost | What it does |
| --- | --- | --- |
| `quote_hosted_manuscript_review` | **Free** | Validates language (6,000 English words / 10,000 Chinese characters / 30 pages), section coverage and upload consent locally, then returns `quote_id`, `artifact_id`, `input_hash`, per-service `allocation`, `max_points` and `expires_at` for one service (reader 20, voice 50, reporting 70, blind_review 180) or the preflight bundle (280 points). `action: "demo"` returns the offline `demo-v1` manuscript and `F1` finding example with no key and no network |
| `run_hosted_manuscript_review` | Points | Starts a review job behind four gates: an explicit `quote_id`, a `max_points` ceiling, `private_upload_consent: true` and `confirm_spend: true`, with an automatic UUID `Idempotency-Key` for safe retries |
| `recheck_hosted_manuscript_review` | Free / Points | Compares a revised manuscript with its parent job; omitting `confirm_spend` keeps the free retention-window diff, while `confirm_spend: true` buys the paid targeted recheck. `action: "delete_artifact"` deletes the retained artifact |

With `JIKEYAN_TOOL_API_KEY` unset, all seven tools return a structured, non-error guidance block instead of failing: the four reference-check tools point at the free zero-auth `verify_and_auto_cite` tool, and the three manuscript-review tools point at the key-free offline demo plus the 37 zero-auth tools. The key is never stored, logged, embedded in a URL or echoed in a response or error message, and manuscript text is never placed in a URL or an error log.

---

## Four pillars

All **44 tools** are organised into four pillars, so an agent can route a clinical-research task to the right engine:

1. **Literature & Clinical Trials Intelligence** (13 tools, including 7 opt-in hosted tools) — multi-source zero-auth search across Europe PMC, OpenAlex, Crossref and bioRxiv/medRxiv with DOI/title deduplication; legal open-access full-text section slicing; OpenAlex citation-graph exploration; zero-hallucination citation verification and auto-citation; ClinicalTrials.gov v2 registry search; and a zero-network Academic BYOK status diagnostic.
2. **R-Verified Clinical Biostatistics** (19 tools) — method selection, sample size, meta-analysis, diagnostic accuracy with DCA, survival analysis, Table 1, propensity-score balance, Table 2 regression, randomization, agreement/reliability, GRADE, multiple imputation, multiplicity control, competing risks, network meta-analysis, calibration, cluster-RCT ICC, interrupted time series and nonparametric tests.
3. **Systematic Review & Reporting Checklists** (9 tools) — PubMed/Europe PMC query builder, PRISMA 2020 flow diagram, CONSORT/STROBE/PRISMA/TRIPOD/CARE/STARD checklists, bilingual SCI phrasebank, DOI/PMID lookup, open-access search, protocol blueprints, submission timelines and the bilingual clinical glossary.
4. **Global Shift Scheduling** (3 tools) — 1–31 day rotas, 2027 holiday overlay calendars and offline search of 7,500 medical OA journals around the same researcher workflow.

---

## The 44 tools

| # | Tool | What it does | Network |
| --- | --- | --- | --- |
| 1 | `recommend_clinical_stat` | Statistical method selection for continuous / binary / survival / ordinal / count outcomes; 1, 2, 3+ groups; independent vs paired; normal vs non-normal; covariate / confounding control. Gives primary test, nonparametric alternative, effect size, assumptions, R + Python code. | Local dataset (49 rules) |
| 2 | `calculate_sample_size` | Closed-form Z-test sample size for `two_proportions`, `two_means`, `paired_means`, `survival_logrank`, `single_proportion`, `roc_auc`, `non_inferiority_proportion`; supports alpha, power, allocation ratio, dropout. Returns per-arm / total / dropout-inflated totals, parameter echo and exact formula. | None (pure math, AS241 quantiles) |
| 3 | `search_sci_phrasebank` | Search 128 bilingual (EN + ZH) publishable SCI medical-writing sentence patterns across 8 manuscript sections; filter by section, keyword, language. | Local dataset |
| 4 | `reporting_checklist` | Item-level CONSORT / STROBE / PRISMA / TRIPOD / CARE / STARD checklists with official item numbers, sections, core requirements and a copy-paste Markdown checkbox list. | Local dataset (204 items) |
| 5 | `lookup_doi_pmid` | DOI or PMID bibliographic lookup via Crossref + NCBI PubMed E-utilities + Europe PMC; Vancouver / APA 7 / GB-T 7714 citations, `jiyue://` deep links. | Public no-auth APIs |
| 6 | `search_open_access` | Legal OA literature search via Europe PMC + OpenAlex + DOAJ, with explicit source and licence tagging (e.g. CC-BY). | Public no-auth APIs |
| 7 | `generate_submission_timeline` | ISO-dated, phase-labelled manuscript timeline from project name, study type, ethics/submission dates and strict milestones, plus validated `https://jikeyan.cn/tools/submission-timeline/` and `jikeyan://open/jikeyan` import links. | None |
| 8 | `generate_shift_cycle` | 1–31 day rota from 21 global presets (or a custom cycle), per-shift counts, nominal hours, RFC 5545 `.ics`, and validated `https://jipaiban.junshian.cn/open/cycle` / `jipaiban://open/cycle` import links. | None |
| 9 | `search_oa_medical_journals` | Offline, sub-second search of 7,500 real DOAJ + OpenAlex medical OA journals; filter by title/ISSN keyword, 41 discipline slugs, explicit no-APC status and limit 1–50; ranked by `works_count`; returns first-party journal pages, OA finder and submission-timeline links. | Local dataset (7,500 journals) |
| 10 | `get_2027_holiday_shift_calendar` | 2027 statutory holidays for 12 countries overlaid on a 1–31 day shift pattern (21 presets or custom codes); holiday-by-holiday day/night/rest overlap, monthly and yearly statistics, full RFC 5545 `.ics` with shift + holiday VEVENTs, and `https://jipaiban.junshian.cn/calendars-2027/country/<country>/` / `jipaiban://open/cycle` links. | Local dataset (141 holidays) |
| 11 | `lookup_clinical_glossary` | Search 120 core clinical research, epidemiology, biostatistics and trial-methodology concepts by English/Chinese name, abbreviation or keyword (`hazard ratio`, `HR`, `CONSORT`, `ITT`, `随机对照`, `p-value`); return the standard definition, formula, reviewer pitfalls, manuscript sentence and first-party glossary links. | Local dataset (120 terms, 15 categories) |
| 12 | `design_clinical_study_protocol` | Build a structured protocol skeleton for eight study designs (RCT, cohort, case-control, cross-sectional, diagnostic accuracy, systematic review/meta-analysis, case report, prediction model): PICO/PECO/CARE elements, matching reporting standard, statistical methods, sample-size entry point, bias controls, submission timeline and first-party tool/guideline links. | Local dataset (8 blueprints) |
| 13 | `run_meta_analysis` | Pool binary (OR/RR/RD, Haldane +0.5 zero-cell correction), continuous (MD/Hedges g SMD) or generic (HR/OR/MD) studies with DerSimonian-Laird random effects, fixed effect or both. Returns per-study effects, 95% CIs and weights, pooled effect, z/p, Cochran Q, I², τ², 95% prediction interval (k ≥ 3) and the Egger regression test (k ≥ 3). | None (pure math) |
| 14 | `evaluate_diagnostic_accuracy` | Compute sensitivity, specificity, PPV, NPV, accuracy, F1, Youden J and Cohen κ with Wilson and Clopper-Pearson 95% CIs; LR+/LR- with Simel 1991 CIs; DOR with Woolf CI and Haldane correction; optional prevalence recalibration of PPV/NPV and decision-curve net-benefit analysis versus treat-all and treat-none. | None (pure math) |
| 15 | `calculate_survival_km_logrank` | Kaplan-Meier curves with Greenwood log-log 95% CIs, median survival with Brookmeyer-Crowley CI, landmark survival, the Mantel-Haenszel log-rank test for two or more groups, and RMST / delta-RMST with standard errors, 95% CI and p-value. | None (pure math) |
| 16 | `generate_clinical_table1` | Build a publication-ready Table 1 from tidy observations: Mean ± SD with Welch t (2 groups) or one-way ANOVA (3+); Median [Q1, Q3] with R type-7 quantiles and tie-corrected Mann-Whitney U or Kruskal-Wallis H; n (%) with Pearson chi-square that switches to two-sided Fisher exact for a 2×2 table whose smallest expected count is below 5; overall and per-group summaries, missing counts, continuous / binary / multi-category SMD, and Markdown or LaTeX booktabs output. | None (pure math) |
| 17 | `evaluate_covariate_balance_psm` | Propensity-score balance diagnostics: per-covariate treated/control means and SDs, signed SMD, variance ratio and |SMD| threshold flag for binary and continuous covariates; optional weight column adds Kish effective sample size and weighted (post-matching / post-IPTW) SMD and variance-ratio comparison. | None (pure math) |
| 18 | `run_clinical_regression` | Publication-grade Table 2 regression. **OLS**: univariate and multivariable β, classical SE, 95% CI, t, p, R², adjusted R², overall F and VIF. **Logistic**: univariate and multivariable IRLS with OR, 95% CI, Wald z/p, AIC, likelihood-ratio test, Nagelkerke R² and rank-based AUC. **Modified Poisson**: Zou (2004) log link with HC1 sandwich SE for RR, 95% CI, z and p. Renders Markdown, LaTeX booktabs or both. | None (pure math) |
| 19 | `generate_rct_randomization` | Reproducible allocation sequences by simple, permuted-block or stratified permuted-block randomization. Deterministic mulberry32 PRNG, per-arm and per-stratum balance, block-size distribution, a canonical allocation CSV with a **SHA-256 tamper-evident digest**, and a CONSORT methods paragraph draft. | None (pure math) |
| 20 | `evaluate_agreement_reliability` | Cohen κ with none / linear / quadratic weights plus Gwet's AC1 and jackknife CIs; all six Shrout-Fleiss ICC forms with two-way ANOVA mean squares, F, p and 95% CI; Bland-Altman bias, limits of agreement with CIs, proportional bias and Lin's CCC; Cronbach's α with the Feldt CI and alpha-if-item-deleted. | None (pure math) |
| 21 | `grade_evidence_sof` | GRADE summary-of-findings engine. OR / RR / HR effects and their 95% CIs are translated into assumed and corresponding risk per 1,000, absolute risk difference and an Altman (1998) NNTB/NNTH confidence interval; MD / SMD are reported as differences. Certainty starts at High (RCT) or Low (observational), applies five downgrade and three upgrade domains, and renders Markdown or LaTeX SoF tables. | None (pure math) |
| 22 | `pool_multiple_imputation_rubin` | Rubin's Rules (1987) with Barnard-Rubin (1999) degrees of freedom: Q̄, Ū, B, T, pooled SE, RIV, λ, FMI, df_old, df_adj, t-based 95% CI and two-sided p. Optional binary tipping-point analysis with MAR, best-case and worst-case anchors, a 5×5 grid of extra events and a significance/direction flip summary. | None (pure math) |
| 23 | `adjust_multiple_testing_fdr` | Two modes. `adjust`: Bonferroni, Holm, Hochberg, Hommel, Šidák, Benjamini-Hochberg and Benjamini-Yekutieli adjusted p-values with significance flags, matching R `stats::p.adjust()` operation order and tie-breaking. `spending`: Lan-DeMets O'Brien-Fleming, Pocock or Hwang-Shih-DeCani group-sequential alpha spending with cumulative alpha, incremental alpha, Z boundaries and nominal two-sided p boundaries. | None (pure math) |
| 24 | `analyze_competing_risks_cif` | Competing-risks engine for research methodology. Per-group Aalen-Johansen cumulative incidence functions for every cause with the Aalen (1978) influence-function SE and log-log 95% CIs; CIF, naive 1 - KM and the over-estimate bias `(1 - KM) - CIF` at landmarks; the partition identity `sum_k CIF_k + S_event_free = 1`; and, for two or more groups, the exact Gray (1988) K-sample subdistribution-hazard test (chi-square, df, p) that reduces to the Mantel-Haenszel log-rank test when no competing events are present. | None (pure math) |
| 25 | `run_network_meta_analysis` | Rücker (2012) graph-theoretical network meta-analysis for two-arm and multi-arm trials: exact Moore-Penrose pseudoinverse down-weighting, connectivity validation, common-effect and generalised DerSimonian-Laird random effects (τ², `Q_total = Q_within + Q_between`, I²), every treatment versus the reference with 95% CIs, a full all-pairs league table (Markdown + matrix), Rücker & Schwarzer (2015) P-score ranking summing exactly to K/2, and back-calculation node-splitting for closed loops. | None (pure math) |
| 26 | `build_pubmed_clinical_query` | Build a balanced PubMed Boolean query and a matching Europe PMC query for ten study designs, with optional synonyms and PICO elements. Broad scope keeps concept + design; narrow scope adds intervention, comparator, outcome and a has-abstract limit. Returns the exact queries, a PRISMA-S source record, balanced-parenthesis validation and a direct MeSH browser link. | None (string construction) |
| 27 | `generate_prisma_2020_flow` | Convert PRISMA 2020 screening counts into a saveable vector SVG flow diagram and a Markdown summary table, while checking four arithmetic conservation identities (identified, screened, assessed, included). Returns pass/fail detail per identity and a `valid` flag; broken flows are reported, never silently fixed. | None (pure math + SVG) |
| 28 | `evaluate_model_calibration` | Calibration evaluation for a binary prediction model: calibration-in-the-large intercept (offset logistic) with SE and 95% CI, Cox logistic recalibration intercept and slope with a Wald test of slope = 1, observed/expected ratio with an exact Poisson CI, Brier score and scaled Brier (index of prediction accuracy), Spiegelhalter z, Hosmer-Lemeshow chi-square with grouped observed-versus-expected detail, DeLong AUC with a 95% CI, and decision-curve net benefit across user thresholds versus treat-all and treat-none. | None (pure math) |
| 29 | `calculate_cluster_rct_icc` | Cluster-randomised trial design engine. `icc` mode estimates one-way random-effects ICC(1) from cluster summaries or raw `(cluster, outcome)` rows with exact ANOVA mean squares, the Searle `n0` for unequal clusters, the Searle/Smith 95% CI, design effect, Eldridge unequal-cluster design effect with the coefficient of variation and effective sample size. `power` and `sample_size` modes handle a continuous mean difference or two binary proportions, inflating the individual sample size by the design effect and using the exact t critical value with noncentral-t power. | None (pure math) |
| 30 | `run_interrupted_time_series` | Segmented interrupted time-series regression `Y_t = b0 + b1*t + b2*post + b3*time_after` with OLS and Newey-West HAC standard errors, t statistics, p-values and 95% CIs, the Durbin-Watson statistic, and counterfactual absolute and relative percentage effects at user horizons. Accepts a 0-based intervention index or a contiguous boolean `post` array. | None (pure math) |
| 31 | `run_nonparametric_clinical_test` | Nonparametric tests. `mann_whitney` returns U, Wilcoxon W, tie-corrected z and two-sided p, the Hodges-Lehmann median shift with an asymptotic Moses 95% CI, Cliff's delta and Vargha-Delaney A. `wilcoxon_paired` returns the signed-rank V, tie-corrected z and p, the Hodges-Lehmann pseudomedian and the matched rank-biserial correlation. `fisher_2x2` returns the exact two-sided Fisher p-value and the conditional maximum-likelihood odds ratio. | None (pure math) |
| 32 | `search_multi_source_literature` | One zero-auth literature search across **Europe PMC + OpenAlex + Crossref + bioRxiv/medRxiv** (Europe PMC `SRC:PPR`), with DOI/title deduplication, merged provenance, year_from/year_to, oa_only and a study-design concept filter (rct, meta_analysis, cohort, diagnostic). Each upstream request is isolated, so one failure degrades gracefully instead of failing the search. Optional BYOK adds **Semantic Scholar** as a fifth source with TLDR + citation counts and **Unpaywall** legal OA links. | Public no-auth APIs |
| 33 | `read_oa_paper_fulltext_slice` | Resolve legal open-access full text from the Europe PMC fullTextXML endpoint by PMCID, PMID or DOI, strip the JATS XML into title, abstract and ordered body sections, then return a clean section or offset slice (`max_chars` default 6000, max 20000) with `has_more` and `next_offset`. No OA XML → non-error response with metadata and the legal DOI/publisher link, plus a **Unpaywall v2** legal OA PDF/landing-page fallback when `UNPAYWALL_EMAIL` is set. | Public no-auth APIs |
| 34 | `explore_citation_graph` | Zero-auth OpenAlex citation-graph explorer for a DOI, PMID or OpenAlex Work ID: focal metadata, `counts_by_year`, backward references, forward citations ranked by citations or recency, and concept-linked related works, with per-edge partial-failure reporting. Optional BYOK adds a non-blocking **Semantic Scholar TLDR + citation** enrichment block via `x-api-key`. | Public no-auth APIs |
| 35 | `verify_and_auto_cite` | Zero-hallucination citation tool. `verify_citations` cross-checks `{doi?, pmid?, title?, year?}` items against Crossref / Europe PMC / OpenAlex and returns verified, mismatch with exact field diffs, or not_found. `auto_cite` finds verified peer-reviewed candidates for short claims and formats them in Vancouver, APA 7, GB/T 7714 or BibTeX. | Public no-auth APIs |
| 36 | `search_clinical_trials_gov` | Search the official **ClinicalTrials.gov API v2** by free text (condition, intervention, term) with status/phase filters, or fetch a single trial by NCT ID; returns normalized protocol fields (status, phase, design, allocation, masking, enrollment, conditions, interventions, primary outcomes, dates, sponsor, URL). | Public no-auth API |
| 37 | `get_academic_byok_status` | Zero-network, instant diagnostic: boolean `configured` flags for all seven optional Academic BYOK channels plus a `jikeyan_tool_api_key` boolean for the hosted pilot, the resulting rate-limit tier and the official free registration URL for each, so an agent can guide a user to 10× throughput in seconds. Never reads or returns key values or e-mail addresses. | None (zero network) |
| 38 | `quote_hosted_reference_check` | Free dry-run quote for a batch of claimed references: `quote_id`, `checkable_count`, `duplicate_count`, `max_points` and `expires_at`, with zero credit spent. | Opt-in hosted API |
| 39 | `run_hosted_reference_check` | Start a hosted reference-check job under a mandatory spend gate (`quote_id` + `max_points` + `confirm_spend: true`) with an automatic UUID `Idempotency-Key` for safe retries. | Opt-in hosted API |
| 40 | `get_hosted_reference_check_job` | Free read of job status, numeric progress, points spent, per-reference results and CSV/JSON evidence links. | Opt-in hosted API |
| 41 | `get_hosted_tool_credits` | Free read of available, frozen and total points plus the per-key limits. | Opt-in hosted API |
| 42 | `quote_hosted_manuscript_review` | Free manuscript-review quote: local language, length (6,000 EN words / 10,000 ZH characters / 30 pages), section-coverage and consent validation, then `quote_id`, `artifact_id`, `input_hash`, `allocation`, `max_points` and `expires_at` for a single service or the 280-point preflight bundle. `action: "demo"` returns the offline `demo-v1` + `F1` example with no key and no network. | Opt-in hosted API |
| 43 | `run_hosted_manuscript_review` | Start a manuscript-review job behind `quote_id`, `max_points`, `private_upload_consent: true` and `confirm_spend: true`, with an automatic UUID `Idempotency-Key`; manuscript text is referenced, not retransmitted. | Opt-in hosted API |
| 44 | `recheck_hosted_manuscript_review` | Free retention-window diff by default, paid targeted recheck with `confirm_spend: true`, or `action: "delete_artifact"` to delete the retained manuscript and report. | Opt-in hosted API |

### Example calls

```json
{"name":"recommend_clinical_stat","arguments":{"outcome_type":"binary","groups":2,"design":"independent","covariates":true}}
{"name":"calculate_sample_size","arguments":{"method":"two_proportions","p1":0.35,"p2":0.25,"alpha":0.05,"power":0.8,"dropout_rate":0.1}}
{"name":"search_sci_phrasebank","arguments":{"section":"Discussion & Limitations","keyword":"limitation","language":"both"}}
{"name":"reporting_checklist","arguments":{"standard":"CONSORT","section":"Methods"}}
{"name":"lookup_doi_pmid","arguments":{"identifier":"10.1136/bmj.n71"}}
{"name":"search_open_access","arguments":{"query":"sepsis biomarkers","source":"all","max_results":5,"license":"CC-BY"}}
{"name":"generate_submission_timeline","arguments":{"project_name":"Multicentre sepsis cohort","study_type":"observational_cohort","target_submission_date":"2026-10-15","milestones":[{"name":"Database lock","days_before_submission":75,"owner_role":"statistician"}]}}
{"name":"generate_shift_cycle","arguments":{"days":14,"start_date":"2026-01-05","template":"four_crews_three_shifts"}}
{"name":"search_oa_medical_journals","arguments":{"query":"cardiology","subject":"cardiology","no_apc_only":false,"limit":10}}
{"name":"get_2027_holiday_shift_calendar","arguments":{"country":"china","template_slug":"two_shift_12h_2on2off","start_date":"2027-01-01"}}
{"name":"lookup_clinical_glossary","arguments":{"query":"hazard ratio","lang":"en","limit":5}}
{"name":"design_clinical_study_protocol","arguments":{"study_type":"rct","outcome_type":"survival","lang":"en"}}
{"name":"run_meta_analysis","arguments":{"input_type":"binary","measure":"OR","model":"both","studies":[{"name":"Trial A","e1":20,"n1":100,"e2":10,"n2":100},{"name":"Trial B","e1":30,"n1":120,"e2":15,"n2":110},{"name":"Trial C","e1":25,"n1":90,"e2":12,"n2":95}]}}
{"name":"evaluate_diagnostic_accuracy","arguments":{"tp":40,"fp":10,"fn":10,"tn":140,"prevalence":0.2,"dca_thresholds":[0.1,0.2,0.3]}}
{"name":"calculate_survival_km_logrank","arguments":{"observations":[{"time":6,"event":1,"group":"A"},{"time":10,"event":0,"group":"A"},{"time":8,"event":1,"group":"B"},{"time":12,"event":1,"group":"B"}],"landmarks":[12,24],"rmst_tau":24}}
{"name":"generate_clinical_table1","arguments":{"rows":[{"group":"A","age":30,"los":2,"sex":"M"},{"group":"A","age":38,"los":5,"sex":"F"},{"group":"B","age":40,"los":1,"sex":"M"},{"group":"B","age":48,"los":6,"sex":"M"}],"continuous":["age"],"nonnormal":["los"],"categorical":["sex"],"format":"both"}}
{"name":"evaluate_covariate_balance_psm","arguments":{"rows":[{"treatment":1,"age":40,"sex":1},{"treatment":1,"age":55,"sex":0},{"treatment":0,"age":30,"sex":1},{"treatment":0,"age":60,"sex":0}],"covariates":["age","sex"],"smd_threshold":0.1}}
{"name":"run_clinical_regression","arguments":{"model":"logistic","rows":[{"event":1,"age":64,"sex":1},{"event":0,"age":52,"sex":0},{"event":1,"age":70,"sex":1},{"event":0,"age":48,"sex":0}],"outcome":"event","predictors":["age","sex"],"format":"both"}}
{"name":"generate_rct_randomization","arguments":{"method":"stratified","arms":["Treatment","Control"],"ratio":[1,1],"n":120,"block_sizes":[4,6],"strata":{"center":["C1","C2"],"risk":["low","high"]},"seed":20270101}}
{"name":"evaluate_agreement_reliability","arguments":{"method":"icc","ratings":[[10,11,10],[12,12,13],[14,13,15],[16,15,16],[18,19,17]]}}
{"name":"grade_evidence_sof","arguments":{"outcomes":[{"name":"All-cause mortality","study_design":"rct","measure":"OR","effect":0.72,"ci_low":0.58,"ci_high":0.89,"acr":0.15,"downgrades":{"risk_of_bias":1,"inconsistency":0,"indirectness":0,"imprecision":0,"publication_bias":0}}],"format":"both"}}
{"name":"pool_multiple_imputation_rubin","arguments":{"imputations":[{"estimate":1.20,"se":0.20},{"estimate":1.50,"se":0.2236},{"estimate":1.35,"se":0.2121},{"estimate":1.40,"se":0.2168},{"estimate":1.45,"se":0.2074}],"df_com":100,"alpha":0.05}}
{"name":"adjust_multiple_testing_fdr","arguments":{"mode":"adjust","p_values":[0.01,0.04,0.03,0.005,0.2],"labels":["OS","PFS","ORR","AE","Subgroup"],"methods":["bonferroni","holm","hochberg","hommel","sidak","bh","by"],"alpha":0.05}}
{"name":"build_pubmed_clinical_query","arguments":{"mesh_term":"Sepsis","design":"randomized_trial","synonyms":["septicemia"],"intervention":"early goal-directed therapy","scope":"narrow"}}
{"name":"generate_prisma_2020_flow","arguments":{"records_databases":1200,"records_registers":80,"records_identified_total":1280,"duplicates_removed":200,"records_screened":1080,"records_excluded":900,"reports_sought":180,"reports_not_retrieved":0,"reports_assessed":180,"reports_excluded":40,"studies_included":140}}
{"name":"evaluate_model_calibration","arguments":{"probabilities":[0.02,0.05,0.08,0.12,0.15,0.2,0.25,0.3,0.35,0.4,0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8,0.85,0.9],"outcomes":[0,0,0,0,1,0,1,0,1,1,0,1,1,0,1,1,1,1,1,1],"groups":10}}
{"name":"calculate_cluster_rct_icc","arguments":{"mode":"sample_size","outcome_type":"continuous","mean_difference":5,"sd":10,"icc":0.1,"cluster_size":20,"cv":0.3,"power":0.8}}
{"name":"run_interrupted_time_series","arguments":{"outcomes":[100,102,101,104,103,105,107,106,108,109,110,112,118,120,119,122,123,124,126,125,127,128,130,131],"intervention_index":12,"horizons":[1,6,12]}}
{"name":"run_nonparametric_clinical_test","arguments":{"method":"mann_whitney","x":[12,15,14,10,18,16,13,11,17,19],"y":[16,19,18,21,22,17,20,15,23,24]}}
{"name":"search_multi_source_literature","arguments":{"query":"sepsis biomarkers","year_from":2020,"year_to":2025,"oa_only":true,"study_design":"cohort","limit":10}}
{"name":"read_oa_paper_fulltext_slice","arguments":{"identifier":"PMC9000001","section":"Methods","offset":0,"max_chars":6000}}
{"name":"explore_citation_graph","arguments":{"identifier":"10.1186/s13054-023-00001-1","direction":"both","cited_by_sort":"citations","limit":10}}
{"name":"verify_and_auto_cite","arguments":{"mode":"verify_citations","citations":[{"doi":"10.1136/bmj.n71","title":"Effect of a clinical decision support intervention on mortality","year":2021}]}}
{"name":"search_clinical_trials_gov","arguments":{"query":"sepsis early warning","status":"RECRUITING","phase":"PHASE2","limit":10}}
{"name":"get_academic_byok_status","arguments":{"verbose":true}}
{"name":"quote_hosted_reference_check","arguments":{"citations":[{"doi":"10.1136/bmj.n71","title":"Effect of a clinical decision support intervention on mortality","year":2021}]}}
{"name":"run_hosted_reference_check","arguments":{"quote_id":"q_2027_7f3a91","max_points":12,"confirm_spend":true}}
{"name":"get_hosted_reference_check_job","arguments":{"job_id":"job_2027_44b2e1"}}
{"name":"get_hosted_tool_credits","arguments":{"verbose":true}}
{"name":"quote_hosted_manuscript_review","arguments":{"action":"demo"}}
{"name":"quote_hosted_manuscript_review","arguments":{"language":"en","services":["preflight"],"blocks":[{"block_id":"a1","section":"Abstract","text":"Exposure X reduced the event rate."},{"block_id":"m1","section":"Methods","text":"We conducted a retrospective cohort study."},{"block_id":"r1","section":"Results","text":"There were 12 events among 100 exposed and 18 among 100 unexposed participants."},{"block_id":"d1","section":"Discussion","text":"It is worth noting that exposure X prevented these events."}],"private_upload_consent":true}}
{"name":"run_hosted_manuscript_review","arguments":{"quote_id":"q_ms_2027_9c4e21","max_points":280,"private_upload_consent":true,"confirm_spend":true}}
{"name":"recheck_hosted_manuscript_review","arguments":{"parent_job_id":"job_ms_2027_71ab30","language":"en","blocks":[{"block_id":"a1","section":"Abstract","text":"Exposure X was associated with a lower observed event rate."}],"confirm_spend":false}}
```

---

## Open datasets (CC-BY-4.0)

The eight datasets back 125,446+ 8-language reference pages on `jikeyan.cn` and `global.jikeyan.cn`.

Ready for HuggingFace Datasets and Zenodo; see [`datasets/README.md`](datasets/README.md) for the HuggingFace Dataset Card with YAML frontmatter, full field reference, compliance statement and BibTeX citation.

| File | Content |
| --- | --- |
| [`datasets/sci-medical-phrasebank-bilingual.jsonl`](datasets/sci-medical-phrasebank-bilingual.jsonl) | 128 EN/ZH academic sentence patterns (also `.csv`) |
| [`datasets/clinical-biostatistics-decision-tree.json`](datasets/clinical-biostatistics-decision-tree.json) | 49 ordered statistical decision rules |
| [`datasets/clinical-reporting-checklists.json`](datasets/clinical-reporting-checklists.json) | 6 standards, 204 numbered checklist items |
| [`datasets/shift-work-cycle-templates.json`](datasets/shift-work-cycle-templates.json) | 21 global shift-cycle templates |
| [`datasets/oa-medical-journals-7500.json`](datasets/oa-medical-journals-7500.json) | 7,500 DOAJ + OpenAlex medical OA journals, 41 discipline slugs, APC status and works counts |
| [`datasets/public-holidays-2027-12countries.json`](datasets/public-holidays-2027-12countries.json) | 141 statutory 2027 public holidays across 12 countries |
| [`datasets/clinical-research-glossary-120.json`](datasets/clinical-research-glossary-120.json) | 120 bilingual clinical research and biostatistics concepts with formulas, pitfalls and manuscript sentences |
| [`datasets/study-protocol-blueprints.json`](datasets/study-protocol-blueprints.json) | 8 clinical study design blueprints with PICO/PECO, reporting standards, methods and timelines |

```python
from datasets import load_dataset
ds = load_dataset("json", data_files="datasets/sci-medical-phrasebank-bilingual.jsonl", split="train")
print(len(ds), ds[0]["en"])
```

Citation:

```bibtex
@misc{jikeyan_research_mcp_datasets_2026,
  title  = {Jikeyan Clinical Research Open Datasets},
  author = {Jikeyan Research MCP contributors},
  year   = {2026},
  howpublished = {\url{https://github.com/871922384/jikeyan-research-mcp}},
  license = {CC-BY-4.0}
}
```

---

## Open-source ecosystem

The statistical engines are also available as standalone MIT-licensed CLIs, and the wider Jikeyan toolchain publishes reusable skills, datasets and reporting references. The matrix below lists all **30 public GitHub repositories** in the ecosystem; every one is public and no-auth.

| Repository | Role |
| --- | --- |
| [`jikeyan-research-mcp`](https://github.com/871922384/jikeyan-research-mcp) | This MCP server and its eight CC-BY-4.0 datasets |
| [`jikeyan-agent-skills`](https://github.com/871922384/jikeyan-agent-skills) | Agent skills that route clinical-research tasks to the Jikeyan toolchain |
| [`open-biomedical-oa-journals`](https://github.com/871922384/open-biomedical-oa-journals) | CC-BY-4.0 open-access biomedical journal index |
| [`global-shift-calendars-2027-ics`](https://github.com/871922384/global-shift-calendars-2027-ics) | 2027 global public-holiday and shift calendars as RFC 5545 `.ics` |
| [`clinical-biostatistics-and-reporting-checklists`](https://github.com/871922384/clinical-biostatistics-and-reporting-checklists) | Biostatistics decision rules and CONSORT/STROBE/PRISMA/TRIPOD/CARE/STARD checklists |
| [`medical-sample-size-calculator`](https://github.com/871922384/medical-sample-size-calculator) | Closed-form clinical sample-size and power calculator |
| [`pubmed-doi-open-access-cli`](https://github.com/871922384/pubmed-doi-open-access-cli) | PubMed, DOI and legal open-access metadata CLI |
| [`clinical-research-figure-templates`](https://github.com/871922384/clinical-research-figure-templates) | Reproducible clinical-research figure templates |
| [`meta-analysis-calculator-cli`](https://github.com/871922384/meta-analysis-calculator-cli) | Standalone meta-analysis CLI backing tool #13 |
| [`diagnostic-test-accuracy-cli`](https://github.com/871922384/diagnostic-test-accuracy-cli) | Standalone diagnostic accuracy and DCA CLI backing tool #14 |
| [`survival-analysis-km-logrank-cli`](https://github.com/871922384/survival-analysis-km-logrank-cli) | Standalone Kaplan-Meier, log-rank and RMST CLI backing tool #15 |
| [`clinical-table1-baseline-cli`](https://github.com/871922384/clinical-table1-baseline-cli) | Zero-dependency Table 1 generator backing tool #16 |
| [`propensity-score-matching-cli`](https://github.com/871922384/propensity-score-matching-cli) | Zero-dependency PSM / IPTW balance and effect CLI backing tool #17 |
| [`clinical-regression-models-cli`](https://github.com/871922384/clinical-regression-models-cli) | Zero-dependency Table 2 regression CLI (OLS + VIF, logistic OR, Zou modified Poisson robust RR) backing tool #18 |
| [`clinical-trial-randomization-cli`](https://github.com/871922384/clinical-trial-randomization-cli) | Zero-dependency randomization CLI with SHA-256 audit verification backing tool #19 |
| [`clinical-agreement-reliability-cli`](https://github.com/871922384/clinical-agreement-reliability-cli) | Zero-dependency agreement and reliability CLI (kappa, AC1, ICC, Bland-Altman, Cronbach) backing tool #20 |
| [`clinical-evidence-grading-grade-cli`](https://github.com/871922384/clinical-evidence-grading-grade-cli) | Zero-dependency GRADE certainty and summary-of-findings CLI with Altman NNT intervals backing tool #21 |
| [`missing-data-rubins-rules-cli`](https://github.com/871922384/missing-data-rubins-rules-cli) | Zero-dependency Rubin / Barnard-Rubin pooling and tipping-point CLI backing tool #22 |
| [`clinical-multiple-testing-fdr-cli`](https://github.com/871922384/clinical-multiple-testing-fdr-cli) | Zero-dependency seven-method p-value adjustment and group-sequential spending CLI backing tool #23 |
| [`clinical-competing-risks-cif-cli`](https://github.com/871922384/clinical-competing-risks-cif-cli) | Zero-dependency Aalen-Johansen CIF, Gray test, cause-specific Cox and Fine-Gray CLI backing tool #24 |
| [`clinical-network-meta-analysis-cli`](https://github.com/871922384/clinical-network-meta-analysis-cli) | Zero-dependency Rücker 2012 graph-theoretical network meta-analysis CLI with P-scores and node-splitting backing tool #25 |
| [`clinical-biostatistics-r-templates`](https://github.com/871922384/clinical-biostatistics-r-templates) | 16 reproducible R scripts for clinical biostatistics, synthetic datasets and a base-R test suite |
| [`jikeyan-agent-skill`](https://github.com/871922384/jikeyan-agent-skill) | Agent skill for the Jikeyan public research API |
| [`clinical-research-and-shift-templates`](https://github.com/871922384/clinical-research-and-shift-templates) | Bilingual clinical-research, submission and shift-rotation templates |
| [`awesome-shift-work-schedules-and-ics-templates`](https://github.com/871922384/awesome-shift-work-schedules-and-ics-templates) | Curated global shift-work schedule directory with validated ICS templates |
| [`awesome-free-clinical-research-tools`](https://github.com/871922384/awesome-free-clinical-research-tools) | Curated directory of free, no-login, local-first clinical research tools |

---

## Community & Open-Source Collaboration

This project is MIT-licensed and built in the open, and contributions from researchers, clinicians, librarians, statisticians, translators and developers worldwide are welcome. You do not need to be a maintainer to make it better.

**Ways to contribute**

* **New tools or data sources** — add a legal public API adapter (with offline fixtures) or a new statistical engine with R/Python parity tests.
* **Translations and documentation** — improve English or Chinese tool descriptions, README sections, examples and tutorials, or add another language.
* **Benchmarks and test fixtures** — contribute validation datasets, reference outputs, R/Python parity cases and deterministic offline mocks.
* **Methodology and compliance review** — report a formula discrepancy with a citation, or flag a compliance boundary that needs tightening.
* **Bug reports and feature requests** — reproducible issues with the exact tool name, arguments and returned payload are the fastest to fix.

**How to collaborate**

1. Search existing [GitHub Issues](https://github.com/871922384/jikeyan-research-mcp/issues) and open a new issue with a minimal reproducible example.
2. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the local setup, test policy and code style.
3. Add or update tests, run `npm test` until it is fully green, and open a pull request from your branch. Release tagging and publication are handled by the maintainers.
4. For portal feedback and tool suggestions, use <https://global.jikeyan.cn/en/tools/> (English) or <https://jikeyan.cn/tools/> (Chinese).

Every contribution is reviewed for correctness, offline-testability and the compliance redlines below. Be respectful and evidence-based: cite the paper or standard behind a methodological change, and never include patient data, credentials or paywalled content in an issue or fixture.

---

## Compliance boundaries

* **Shift scheduling**: no payroll, salary, wage or overtime calculation; nominal hours are scheduling estimates only. No hospital, employer, health system or government endorsement is claimed.
* **DOI / PMID / open access**: legal public no-auth metadata APIs only (Crossref, NCBI E-utilities, Europe PMC, OpenAlex, DOAJ). No full-text retrieval, no paywall or publisher access-control circumvention. No Clarivate JCR, Impact Factor, quartile or ranking claims, no Zotero/Clarivate official partnership claims.
* **OA journal index**: directory and open-access/APC metadata only. No commercial metrics, no Impact Factor, no Clarivate JCR, no CAS partition data, no paywall circumvention and no full-text redistribution.
* **Holiday / shift calendar**: reference dates and nominal scheduling hours only. No payroll, wage, overtime or salary calculation; no government, hospital or employer endorsement. China adjustments follow the State Council announcement and other countries follow local official publications.
* **Submission timeline**: no patient, case-level or PHI fields are accepted or emitted (strict schemas plus a forbidden-field scan). Not a medical diagnostic or treatment tool, and not an official or paid agent service.
* **Statistics tools**: educational decision support, not a substitute for a qualified statistician, ethics committee or institutional review. Reporting-checklist wording is paraphrased; authoritative wording is published by the EQUATOR Network.
* **Table 1 and propensity-score balance engines**: statistical typesetting and balance diagnostics only. Table 1 does not store or transmit real patient PHI and does not constitute medical diagnosis or treatment advice; the balance engine is not a causal treatment-effect estimator and must not guide patient-level treatment decisions. All inputs should be de-identified analysis datasets.
* **Meta-analysis, diagnostic accuracy and survival engines**: pure mathematical research-methodology calculations only. The meta-analysis engine reports heterogeneity and small-study statistics, not clinical effectiveness conclusions. The diagnostic accuracy engine does not diagnose, screen, triage or make patient-level clinical decisions. The survival engine does not provide clinical prognosis or treatment advice. No engine accepts patient identifiers or protected health information, and all outputs are for statistical methodology, manuscript preparation and teaching.
* **Table 2 regression, randomization and agreement engines**: statistical modelling, allocation-sequence generation and measurement evaluation only. They do not make medical diagnoses, treatment recommendations or patient-level decisions, do not replace a qualified statistician, and must not receive real patient identifiers or PHI. Randomization output is for protocol planning and methods teaching; a real trial must follow GCP, a validated randomization system and independent statistician double-checking. All outputs are for statistical methodology, manuscript preparation and teaching.
* **GRADE, multiple-imputation and multiple-testing engines**: evidence-grading, missing-data pooling and multiplicity control are research-methodology calculations only. They do not constitute medical diagnosis, patient-level treatment advice or a substitute for a systematic-review team, trial statistician or independent data-monitoring committee. No engine accepts patient identifiers or protected health information, and all outputs are for methodology, manuscript preparation and teaching.
* **PubMed query builder**: query-string construction only. It does not retrieve full text, does not bypass publisher access controls and is not medical advice.
* **PRISMA 2020 flow**: arithmetic and SVG rendering only. It contains no literature records, no human-subject records and no medical advice.
* **Calibration, cluster-trial, interrupted time-series and nonparametric engines**: research-methodology calculations only. Calibration output evaluates a supplied prediction model and does not diagnose or screen. Cluster-trial output is planning arithmetic, not a substitute for a trial statistician or ethics review. Interrupted time-series output does not establish causation. Nonparametric tests report statistical associations, not clinical conclusions. No engine accepts patient identifiers or protected health information, and all outputs are for methodology, manuscript preparation and teaching.
* **Literature and clinical-trial intelligence (v2.0.0)**: legal public no-auth metadata and open-access APIs only (Europe PMC, OpenAlex, Crossref, ClinicalTrials.gov v2). Open-access full text is read only from the Europe PMC open-access subset under the article licence; no paywall or publisher access-control circumvention, no full-text redistribution beyond that licence, and no JCR, impact factor, quartile or ranking claims. Citation counts are reported exactly as supplied by OpenAlex or Europe PMC. Citation verification never invents identifiers: only DOIs/PMIDs returned by an upstream API are reported, and final references must still be checked in the target journal format. ClinicalTrials.gov output is registry metadata for research planning, not medical advice, not an individual eligibility determination, and not a substitute for the official protocol or a clinician.
* **Optional Academic BYOK (v2.1.0, extended in v2.2.0)**: the seven BYOK channels are strictly optional local environment variables. Key values and e-mail addresses are never stored, logged, echoed or returned by any tool, error message or diagnostic; only boolean `configured` flags are exposed. No credential is bundled with this repository, no key is required for any tool, and no user secret is transmitted to Jikeyan servers. Unpaywall and Semantic Scholar results remain legal open-access metadata and citation signals only, with no paywall bypass and no ranking or metric claims.
* **Jikeyan Hosted Tool API pilot (v2.2.0, extended in v2.3.0)**: explicit opt-in and prepaid-point billing only. Quoting, job reads and balance reads are free; only `run_hosted_reference_check` and `run_hosted_manuscript_review` spend points, and only behind a `quote_id`, a caller-supplied `max_points` ceiling and `confirm_spend: true`, with an automatic `Idempotency-Key` so retries cannot double-charge. The manuscript-review pilot additionally requires `private_upload_consent: true` before any manuscript text is uploaded, keeps manuscript text out of URLs and error logs, and supports an offline synthetic demo with no key and no network. The key is never stored, logged, placed in a URL or returned. Hosted evidence does not relax the no-paywall and no-metric-claims boundaries above, and every reference must still be re-checked in the target journal format.

---

## Development

```bash
npm install
npm test          # node --test: unit + MCP stdio E2E
npm run test:unit
npm run test:e2e
```

Layout: `bin/` (executable), `src/tools/` (44 tools), `src/lib/` (data loading, AS241 probit, ICS, links, HTTP, response formatting, literature parsing, GRADE, Rubin, multiple testing, competing risks, graph-theoretical network meta-analysis), `src/server.js` (McpServer), `datasets/`, `test/`.

`lookup_doi_pmid`, `search_open_access`, `search_multi_source_literature`, `read_oa_paper_fulltext_slice`, `explore_citation_graph`, `verify_and_auto_cite`, `search_clinical_trials_gov` and the seven hosted pilot tools accept an injected `fetch` implementation in their `run(params, deps)` signature, so unit tests never need network access.

## 中文说明

本项目是面向临床科研、医护与 AI Agent 的 MIT 开源 MCP Server + 公开结构化数据集，**免鉴权、即装即用**，Node.js >= 20，纯 ESM JavaScript，仅依赖 `@modelcontextprotocol/sdk` 与 `zod`。

* **44 大工具**：**文献与临床试验情报（13 个，含 7 个可选托管工具）**、可选 Academic BYOK 状态诊断（`get_academic_byok_status`）——Europe PMC + OpenAlex + Crossref + bioRxiv/medRxiv 四源零鉴权检索（DOI/标题去重、来源合并、年份/OA/研究设计筛选）、合法 OA 全文分节切片（JATS XML → 结构化章节 + offset/max_chars 分页）、OpenAlex 引文网络探索（逐年被引、参考文献、施引文献、相关文献）、零幻觉引文核验与自动引用（DOI/PMID/标题/年份逐字段比对，Vancouver/APA 7/GB-T 7714/BibTeX）、ClinicalTrials.gov v2 注册库检索；临床统计方法选型、纯数学样本量计算、中英双语 SCI 写作句型库、国际报告规范核对清单、DOI/PMID 题录查询、合法开放获取检索、投稿推进时间线、1–31 天倒班排班（含标准 `.ics` 日历与一键导入链接）、7,500 本医学 OA 期刊离线检索、12 国 2027 法定节假日叠加倒班日历、120 条中英双语临床研究术语速查、8 类临床研究设计方案骨架生成，以及五大临床生物统计计算引擎：Meta 分析（DL/FE、Q/I²/τ²、预测区间、Egger）、诊断准确性与 DCA（Sens/Spec/PPV/NPV、LR、DOR、κ、净获益）、生存分析（KM + Greenwood log-log CI + Log-Rank + RMST）、Table 1 基线表（Mean±SD / Median [Q1,Q3]、Welch t / ANOVA / Mann-Whitney / Kruskal-Wallis / χ² / Fisher、SMD、Markdown + LaTeX booktabs）、PSM 协变量平衡（SMD、方差比、Kish ESS、加权前后对比），三大高精度临床计算引擎：Table 2 回归（OLS + VIF、Logistic OR + AUC、Zou 2004 改良 Poisson + HC1 稳健 RR）、可复现 RCT 随机化（简单/区组/分层区组、SHA-256 防篡改摘要、CONSORT 草稿）、一致性/信度评估（Cohen/加权 κ、Gwet AC1、6 型 ICC、Bland-Altman + Lin CCC、Cronbach α），以及三个方法学引擎：GRADE 证据分级与 SoF（OR/RR/HR → 每千人假定风险与对应风险、ARD、Altman 1998 NNTB/NNTH 区间、5 项降级 + 3 项升级、Markdown/LaTeX）、多重插补 Rubin 合并（Rubin 1987 + Barnard-Rubin 1999 df、RIV/λ/FMI、二元 tipping-point 5×5 网格）、多重检验与成组序贯（7 法 p 值校正与 R `stats::p.adjust()` 逐位对齐、O'Brien-Fleming/Pocock/HSD α 消耗与精确递推边界），以及两个高精度方法学引擎：竞争风险（Aalen-Johansen CIF、Aalen 影响函数标准误与 log-log 95% CI、1 - KM 高估偏倚、Gray 1988 K 组检验）与网状 Meta 分析（Rücker 2012 图论实现、多臂试验伪逆降权、广义 DerSimonian-Laird τ²、全两两 League Table、Rücker & Schwarzer 2015 P-score、闭合环节点拆分），以及两个检索与报告工具：PubMed / Europe PMC 平衡布尔检索式与 PRISMA-S 记录、PRISMA 2020 四重守恒校验与可保存矢量 SVG 流程图，以及四个方法学引擎：预测模型校准（CITL、Cox 校准斜率、O/E 比值、Brier/IPA、Spiegelhalter z、Hosmer-Lemeshow、DeLong AUC、决策曲线净获益）、整群随机试验 ICC(1)（Searle n0、设计效应、Eldridge 不等簇设计效应与 CV、有效样本量、非中心 t 检验效能与样本量）、中断时间序列（分段回归、Newey-West HAC 标准误、Durbin-Watson、反事实绝对/相对效应）、非参数检验（Mann-Whitney U、Wilcoxon 符号秩、Fisher 精确检验、Hodges-Lehmann 估计、Cliff δ、Vargha-Delaney A）。全部 44 个工具按四大支柱组织：文献与临床试验情报、R 验证临床生物统计、系统综述与报告规范、全球排班。
* **8 套数据集**（CC-BY-4.0）：128 条双语句型（JSONL + CSV）、49 条统计决策规则、6 项规范共 204 条核对条目、21 套全球轮班模板、7,500 本 DOAJ + OpenAlex 医学 OA 期刊索引、12 国 141 个 2027 法定节假日、120 条双语临床研究术语、8 类研究设计蓝图，符合 HuggingFace Datasets / Zenodo 上传标准。
* **可选 Academic BYOK（v2.1.0，纯本地、零中心密钥）**：7 个可选渠道全部免费且严格可选——`OPENALEX_API_KEY` / `OPENALEX_MAILTO`、`NCBI_API_KEY` / `NCBI_EMAIL`、`SEMANTIC_SCHOLAR_API_KEY`（新增 Semantic Scholar 并行检索与 TLDR/被引增强）、`UNPAYWALL_EMAIL`（Unpaywall v2 合法 OA 链接与全文回退）、`CROSSREF_MAILTO`（Crossref polite pool），最高可解锁约 10 倍吞吐。所有密钥只从本地进程环境读取，不落盘、不写日志、不回显、不上传极科研服务器；工具响应仅暴露布尔 `configured` 标志。新增零网络诊断工具 `get_academic_byok_status`，一次调用即可告知哪些渠道已激活、当前速率档位与官方免费注册链接。不配置任何变量时，全部 44 个工具保持 100% 零鉴权可用。
* **7 个可选托管工具（v2.2.0 起 4 个引文核验，v2.3.0 新增 3 个整稿审查，显式选择加入）**：设置 `JIKEYAN_TOOL_API_KEY` 后才启用，默认完全关闭且不发起任何网络请求——引文核验侧包括 `quote_hosted_reference_check`（免费报价试算，消耗 0 积分）、`run_hosted_reference_check`（必须同时携带 `quote_id`、`max_points` 与 `confirm_spend: true` 才可扣点，自动附加 UUID `Idempotency-Key` 防重复扣费）、`get_hosted_reference_check_job`（免费读取任务进度与 CSV/JSON 证据）、`get_hosted_tool_credits`（免费读取可用/冻结/总积分与配额）；整稿审查侧包括 `quote_hosted_manuscript_review`（本地校验语言、6,000 英文词 / 10,000 中文字 / 30 页长度、章节覆盖与上传同意，返回 `quote_id`/`artifact_id`/`input_hash`/分项 `allocation`/`max_points`/`expires_at`，支持单项 reader 20、voice 50、reporting 70、blind_review 180 或 280 点 preflight 组合包；`action: "demo"` 无需密钥、零网络返回离线 `demo-v1` 与 `F1` 示例）、`run_hosted_manuscript_review`（必须同时满足 `quote_id`、`max_points`、`private_upload_consent: true` 与 `confirm_spend: true` 四道闸门才发起网络请求，自动附加 UUID `Idempotency-Key`）、`recheck_hosted_manuscript_review`（默认免费比对保留期内两版差异，`confirm_spend: true` 才购买定向复核，`action: "delete_artifact"` 可删除保留稿件与报告）。未配置密钥时七个工具均不报错，而是返回结构化指引：引文核验指向免费的零鉴权 `verify_and_auto_cite`，整稿审查指向零密钥离线 demo 与 37 个免费零鉴权工具；密钥只从本地环境读取，仅经 `Authorization` 头传输，绝不写入 URL、日志或任何响应，稿件正文也绝不进入 URL 或错误日志。
* **社区协作**：项目以 MIT 协议开源，欢迎全球研究者、临床医生、统计与图书情报人员、译者与开发者通过 GitHub Issues 与 Pull Requests 贡献新工具/新数据源、翻译与文档、基准测试与离线 fixture、方法学与合规审查、缺陷报告；也可通过官网 <https://global.jikeyan.cn/en/tools/> 或 <https://jikeyan.cn/tools/> 反馈。详见 [`CONTRIBUTING.md`](CONTRIBUTING.md)。
* **合规红线**：极排班不做任何薪资计算或医院背书；极阅 / OA / DOI 不宣称 JCR、影响因子、分区或 Zotero 官方合作，不绕过付费墙；文献情报工具仅访问公开免鉴权 API（Europe PMC、OpenAlex、Crossref、ClinicalTrials.gov），合法 OA 全文严格遵守文章许可，引文核验不虚构 DOI/PMID，ClinicalTrials.gov 结果仅为注册库元数据、不构成医疗建议或个体入组判断；极科研时间线不含患者、病例或 PHI 字段，不宣称医疗诊断工具或官方付费智能体；三大统计引擎仅用于科研方法学计算，不构成医疗诊断、临床筛查或预后决策。
* 官网：<https://jikeyan.cn/tools/> · 英文站：<https://global.jikeyan.cn/en/tools/> · 句型库：<https://jikeyan.cn/phrasebank/>

## License

Code: MIT (see [LICENSE](LICENSE)). Dataset contents: CC-BY-4.0.
