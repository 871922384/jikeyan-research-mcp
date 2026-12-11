# jikeyan-research-mcp

An **MIT-licensed, no-authentication, install-and-run MCP server** plus **four open structured datasets** for clinical researchers, clinicians, nurses and AI agents.

8 production-quality MCP tools, pure ESM JavaScript, Node.js >= 20, only two runtime dependencies (`@modelcontextprotocol/sdk`, `zod`). No API keys, no telemetry, no account, no `.env`.

```bash
npm install
npm test
node bin/jikeyan-research-mcp.js     # MCP stdio server, ready for any MCP client
```

Every tool returns **structured JSON** (`structuredContent` plus a JSON text block) **and** a **Markdown summary**, with `zod`-validated arguments and English descriptions so international agents can auto-select them.

* Repository: <https://github.com/871922384/jikeyan-research-mcp>
* Chinese tools portal: <https://jikeyan.cn/tools/>
* English tools portal: <https://global.jikeyan.cn/en/tools/>

---

## Quick start (one-click client configuration)

All clients below use the same stdio command. No environment variables or secrets are needed.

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

## The 8 tools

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
```

---

## Open datasets (CC-BY-4.0)

Ready for HuggingFace Datasets and Zenodo; see [`datasets/README.md`](datasets/README.md) for the HuggingFace Dataset Card with YAML frontmatter, full field reference, compliance statement and BibTeX citation.

| File | Content |
| --- | --- |
| [`datasets/sci-medical-phrasebank-bilingual.jsonl`](datasets/sci-medical-phrasebank-bilingual.jsonl) | 128 EN/ZH academic sentence patterns (also `.csv`) |
| [`datasets/clinical-biostatistics-decision-tree.json`](datasets/clinical-biostatistics-decision-tree.json) | 49 ordered statistical decision rules |
| [`datasets/clinical-reporting-checklists.json`](datasets/clinical-reporting-checklists.json) | 6 standards, 204 numbered checklist items |
| [`datasets/shift-work-cycle-templates.json`](datasets/shift-work-cycle-templates.json) | 21 global shift-cycle templates |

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

## Compliance boundaries

* **Shift scheduling**: no payroll, salary, wage or overtime calculation; nominal hours are scheduling estimates only. No hospital, employer, health system or government endorsement is claimed.
* **DOI / PMID / open access**: legal public no-auth metadata APIs only (Crossref, NCBI E-utilities, Europe PMC, OpenAlex, DOAJ). No full-text retrieval, no paywall or publisher access-control circumvention. No Clarivate JCR, Impact Factor, quartile or ranking claims, no Zotero/Clarivate official partnership claims.
* **Submission timeline**: no patient, case-level or PHI fields are accepted or emitted (strict schemas plus a forbidden-field scan). Not a medical diagnostic or treatment tool, and not an official or paid agent service.
* **Statistics tools**: educational decision support, not a substitute for a qualified statistician, ethics committee or institutional review. Reporting-checklist wording is paraphrased; authoritative wording is published by the EQUATOR Network.

---

## Development

```bash
npm install
npm test          # node --test: unit + MCP stdio E2E
npm run test:unit
npm run test:e2e
```

Layout: `bin/` (executable), `src/tools/` (8 tools), `src/lib/` (data loading, AS241 probit, ICS, links, HTTP, response formatting), `src/server.js` (McpServer), `datasets/`, `test/`.

`lookup_doi_pmid` and `search_open_access` accept an injected `fetch` implementation in their `run(params, deps)` signature, so unit tests never need network access.

## 中文说明

本项目是面向临床科研、医护与 AI Agent 的 MIT 开源 MCP Server + 公开结构化数据集，**免鉴权、即装即用**，Node.js >= 20，纯 ESM JavaScript，仅依赖 `@modelcontextprotocol/sdk` 与 `zod`。

* **8 大工具**：临床统计方法选型、纯数学样本量计算、中英双语 SCI 写作句型库、国际报告规范核对清单、DOI/PMID 题录查询、合法开放获取检索、投稿推进时间线、1–31 天倒班排班（含标准 `.ics` 日历与一键导入链接）。
* **4 套数据集**（CC-BY-4.0）：128 条双语句型（JSONL + CSV）、49 条统计决策规则、6 项规范共 204 条核对条目、21 套全球轮班模板，符合 HuggingFace Datasets / Zenodo 上传标准。
* **合规红线**：极排班不宣称算薪或医院背书；极阅 / OA / DOI 不宣称 JCR、影响因子、分区或 Zotero 官方合作，不绕过付费墙；极科研时间线不含患者、病例或 PHI 字段，不宣称医疗诊断工具或官方付费智能体。
* 官网：<https://jikeyan.cn/tools/> · 英文站：<https://global.jikeyan.cn/en/tools/> · 句型库：<https://jikeyan.cn/phrasebank/>

## License

Code: MIT (see [LICENSE](LICENSE)). Dataset contents: CC-BY-4.0.
