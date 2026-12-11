---
pretty_name: Jikeyan Clinical Research Open Datasets
annotations_creators:
  - expert-generated
language_creators:
  - expert-generated
language:
  - en
  - zh
license:
  - cc-by-4.0
size_categories:
  - n<1K
  - 1K<n<10K
task_categories:
  - text-generation
  - tabular-classification
  - question-answering
tags:
  - clinical-research
  - biostatistics
  - medical-writing
  - reporting-guidelines
  - nursing
  - shift-schedule
  - sci-writing
  - phrasebank
  - consort
  - strobe
  - prisma
  - tripod
  - care
  - stard
  - open-access
  - mcp
config_name: default
dataset_info:
  features:
    - name: id
      dtype: string
    - name: section
      dtype: string
    - name: category
      dtype: string
    - name: en
      dtype: string
    - name: zh
      dtype: string
  splits:
    - name: train
      num_examples: 128
  builder_name: jikeyan-research-mcp
  dataset_name: sci-medical-phrasebank-bilingual
  version: 1.1.0
---

# Jikeyan Clinical Research Open Datasets

Six structured, expert-authored datasets for clinical research writing, biostatistics education, reporting compliance, open-access journal discovery and shift scheduling. Published alongside the MIT-licensed `jikeyan-research-mcp` MCP server at <https://github.com/871922384/jikeyan-research-mcp>.

* Dataset contents: **CC-BY-4.0**
* Loader/tool code in this repository: **MIT**
* No authentication, no API keys, no telemetry, no network access required to read any dataset.

## Files

| File | Rows / entries | Format | Description |
| --- | --- | --- | --- |
| `sci-medical-phrasebank-bilingual.jsonl` | 128 | JSON Lines, 1 object per line | Bilingual (English / Chinese) SCI medical-writing sentence patterns across 8 manuscript sections. |
| `sci-medical-phrasebank-bilingual.csv` | 128 | RFC 4180 CSV, UTF-8, CRLF, quoted fields | Byte-faithful tabular export of the JSONL above for HuggingFace Datasets auto-loading and spreadsheet use. |
| `clinical-biostatistics-decision-tree.json` | 49 rules | JSON | Ordered rule table mapping outcome type / group count / design / distribution / covariate needs to a primary test, nonparametric alternative, effect size, assumptions and R + Python code. |
| `clinical-reporting-checklists.json` | 6 standards, 204 items | JSON | Item-level checklists for CONSORT, STROBE, PRISMA, TRIPOD, CARE and STARD. |
| `shift-work-cycle-templates.json` | 21 templates | JSON | Calendar-neutral shift-cycle templates with shift codes, times, nominal hours and region descriptions. |
| `oa-medical-journals-5000.json` | 5,000 journals, 40 subjects | JSON | Normalized DOAJ + OpenAlex open-access medical journal directory: title, ISSN/eISSN, discipline slugs, APC status and OpenAlex works count. |
| `public-holidays-2027-12countries.json` | 12 countries, 141 holidays | JSON | Clean 2027 statutory public-holiday reference dates for China, USA, UK, Japan, Germany, France, Spain, South Korea, Brazil, Canada, Australia and Singapore. |

## Field reference

### `sci-medical-phrasebank-bilingual.jsonl` / `.csv`

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Stable identifier, e.g. `ABS-001`; prefix denotes section. |
| `section` | string | One of `Abstract`, `Introduction`, `Methods`, `Ethics & Statistics`, `Results`, `Discussion & Limitations`, `Cover Letter`, `Response to Reviewers`. 16 entries per section. |
| `category` | string | Functional category (e.g. `objective`, `effect_size`, `limitations`, `consent`). |
| `en` | string | Publishable English academic sentence pattern; `[bracketed]` tokens are placeholders for study-specific values. |
| `zh` | string | Corresponding Chinese (Simplified) academic sentence pattern with matching placeholders. |

Placeholders such as `[N]`, `[intervention]`, `[outcome]` and `[date]` mark slots to be filled by the author; they are **not** patient data.

### `clinical-biostatistics-decision-tree.json`

Top level: `name`, `version`, `license`, `description`, `updated`, `inputs` (allowed values for each input dimension), `matching`, `citation_note`, `rule_count`, `rules`.

Each rule: `id`, `when` (partial match conditions; absent keys are wildcards; first matching rule wins), `primary_test`, `nonparametric_alternative`, `effect_size`, `assumptions` (array), `r_code`, `python_code`, `notes`.

Input dimensions: `outcome_type` (`continuous` | `binary` | `survival` | `ordinal` | `count`), `groups` (1 | 2 | 3, where 3 means "3 or more"), `design` (`independent` | `paired`), `distribution` (`normal` | `non_normal` | `unknown`), `covariates` (boolean, whether confounding/covariate control is needed).

### `clinical-reporting-checklists.json`

Top level: `standards` array. Each standard has `id`, `name`, `version`, `scope`, `official_url`, `item_count`, `items`. Each item has `number` (official item number, including lettered subitems), `section`, `requirement` (paraphrased core requirement).

### `shift-work-cycle-templates.json`

Top level: `templates` array (plus `fields`, `compliance_note`, `template_count`). Each template has `id`, `name_en`, `name_zh`, `region`, `category`, `description`, `cycle_length_days`, `cycle` (array of shift codes), `shift_types` (`code`, `name_en`, `name_zh`, `start`, `end`, `hours`, `overnight`, `color`), `estimated_hours_per_cycle`, `notes`. Off/rest days use code `O` with `hours: 0` and null start/end.

### `oa-medical-journals-5000.json`

Top level: `name`, `version`, `license`, `description`, `provenance` (`sources`, `snapshot_date`, `normalization`), `subject_count` (40), `journal_count` (5,000), `subjects`, `journals`, `compliance_note`. Each subject has `slug`, `en`, `zh`, `count`. Each journal has `slug`, `title`, `issn`, `eissn`, `subjects` (array of discipline slugs), `has_apc` (`true` APC, `false` explicit no APC, `null` unknown) and `works_count` (OpenAlex publication volume). Only directory, open-access/APC and discipline metadata are retained; no commercial metrics or citation rankings are present.

### `public-holidays-2027-12countries.json`

Top level: `name`, `version`, `license`, `year` (2027), `description`, `provenance`, `country_count` (12), `holiday_count` (141), `countries`, `compliance_note`. Each country has `slug`, `name_zh`, `name_en`, `name_local`, `locale`, `lang`, `og_locale`, `timezone`, `note` and `holidays`. Each holiday has `date` (YYYY-MM-DD in 2027), `local` and `en`. Dates are reference values; local official announcements prevail.

## Usage

```python
from datasets import load_dataset
ds = load_dataset("json", data_files="sci-medical-phrasebank-bilingual.jsonl", split="train")
print(ds[0]["en"], ds[0]["zh"])
```

```js
import { readFileSync } from "node:fs";
const rows = readFileSync("datasets/sci-medical-phrasebank-bilingual.jsonl", "utf8")
  .trim().split("\n").map(JSON.parse);
```

The MCP tools `search_sci_phrasebank`, `recommend_clinical_stat`, `reporting_checklist`, `generate_shift_cycle`, `search_oa_medical_journals` and `get_2027_holiday_shift_calendar` read these files directly at runtime.

## Compliance statement

* **No patient data.** No protected health information (PHI), case records, identifiers, images or individual-level clinical data are included.
* **No paywall circumvention.** No publisher access controls are bypassed; no full-text content is redistributed.
* **No journal metrics.** No Clarivate JCR, Impact Factor, quartile, ranking, or Zotero/Clarivate affiliation or official partnership is claimed or provided. The OA journal index contains traceable directory and open-access/APC metadata only, with no commercial metrics, no Impact Factor, no Clarivate JCR and no CAS/Chinese Academy of Sciences partition (中科院分区) data.
* **No medical advice.** The biostatistics decision tree and reporting checklists are educational decision support, not diagnostic or treatment tools, and not a substitute for a qualified statistician, ethics committee or institutional review.
* **No wage calculation.** `hours` and `estimated_hours_per_cycle` are nominal scheduling estimates only; they are not payroll, salary, overtime or wage calculations. No hospital, employer, health system or government endorsement is claimed. The 2027 holiday dataset is a scheduling and leave-planning reference only: no payroll, wage, overtime or salary calculation, and China adjustments follow the State Council announcement while other countries follow local official publications.
* **Reporting guideline wording** is paraphrased for practical checklist use; the authoritative wording is published by the EQUATOR Network at the `official_url` of each standard. No endorsement by EQUATOR Network is claimed.

## Citation

```bibtex
@misc{jikeyan_research_mcp_datasets_2026,
  title        = {Jikeyan Clinical Research Open Datasets},
  author       = {Jikeyan Research MCP contributors},
  year         = {2026},
  version      = {1.1.0},
  howpublished = {\url{https://github.com/871922384/jikeyan-research-mcp}},
  license      = {CC-BY-4.0},
  note         = {Bilingual SCI medical phrasebank, biostatistics decision tree,
                  clinical reporting checklists, shift-work cycle templates,
                  5,000 open-access medical journals and 2027 public holidays}
}
```

## Related links

* MCP server repository: <https://github.com/871922384/jikeyan-research-mcp>
* Chinese tools portal: <https://jikeyan.cn/tools/>
* English tools portal: <https://global.jikeyan.cn/en/tools/>
