import { readFileSync } from 'node:fs';

export const ROOT = new URL('../../', import.meta.url);
export const read = name => readFileSync(new URL(name, ROOT), 'utf8');
export const readJson = name => JSON.parse(read(name));

/** Minimal RFC 4180 parser for quoted CSV with CRLF line endings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; i++;
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Build a deterministic fetch mock from ordered route predicates. */
export function makeFetchMock(routes) {
  return async url => {
    const route = routes.find(r => r.match(String(url)));
    if (!route) {
      if (routes.defaultPayload) return jsonResponse(routes.defaultPayload);
      throw new Error(`Unexpected fetch URL in mock: ${url}`);
    }
    return jsonResponse(route.payload);
  };
}

const jsonResponse = payload => ({
  ok: true,
  status: 200,
  json: async () => payload
});

export const CROSSREF_FIXTURE = {
  message: {
    title: ['Effect of a clinical decision support intervention on mortality'],
    author: [{ given: 'Jane', family: 'Doe' }, { given: 'Alan', family: 'Smith' }],
    'container-title': ['BMJ'],
    'short-container-title': ['BMJ'],
    published: { 'date-parts': [[2021, 3, 8]] },
    volume: '372', issue: '8294', page: 'n71',
    DOI: '10.1136/bmj.n71', type: 'journal-article',
    URL: 'https://doi.org/10.1136/bmj.n71',
    license: [{ URL: 'https://creativecommons.org/licenses/by/4.0/' }]
  }
};

export const EPMC_FIXTURE = {
  resultList: {
    result: [{
      title: 'Effect of a clinical decision support intervention on mortality',
      authorString: 'Doe J, Smith A.',
      authorList: { author: [{ fullName: 'Jane Doe', lastName: 'Doe', initials: 'J' }] },
      journalInfo: { journal: { title: 'BMJ', medlineAbbreviation: 'BMJ' }, volume: '372', issue: '8294' },
      pubYear: '2021', pageInfo: 'n71', doi: '10.1136/bmj.n71',
      pmid: '33687921', pmcid: 'PMC1234567', isOpenAccess: 'Y',
      license: 'CC-BY-4.0', source: 'MED', id: '33687921'
    }]
  }
};

export const NCBI_FIXTURE = {
  result: {
    '33687921': {
      title: 'Effect of a clinical decision support intervention on mortality',
      authors: [{ name: 'Doe J', authtype: 'Author' }, { name: 'Smith A', authtype: 'Author' }],
      fulljournalname: 'BMJ', source: 'BMJ', pubdate: '2021 Mar 8',
      volume: '372', issue: '8294', pages: 'n71',
      articleids: [
        { idtype: 'pubmed', value: '33687921' },
        { idtype: 'doi', value: '10.1136/bmj.n71' },
        { idtype: 'pmc', value: 'PMC1234567' }
      ]
    }
  }
};

export const OA_FIXTURES = {
  europe_pmc: {
    resultList: {
      result: [{
        title: 'Open access biomarkers in sepsis', authorString: 'Lee A, Kim B.',
        journalInfo: { journal: { title: 'Critical Care' } }, pubYear: '2023',
        doi: '10.1186/s13054-023-00001-1', pmid: '37000001', pmcid: 'PMC9000001',
        isOpenAccess: 'Y', license: 'CC-BY-4.0', source: 'MED', id: '37000001'
      }]
    }
  },
  openalex: {
    results: [{
      display_name: 'Machine learning for early warning scores',
      authorships: [{ author: { display_name: 'A. Rivera' } }],
      primary_location: { source: { display_name: 'Nature Digital Medicine' }, license: 'cc-by' },
      best_oa_location: { license: 'cc-by' },
      publication_year: 2024, doi: 'https://doi.org/10.1038/s41746-024-00001-1',
      open_access: { is_oa: true, oa_status: 'gold' },
      ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/38000001/' }
    }]
  },
  doaj: {
    results: [{
      bibjson: {
        title: 'Nursing shift patterns and fatigue',
        author: [{ name: 'Chen L' }], year: '2022',
        journal: { title: 'Journal of Nursing Research', license: [{ type: 'CC-BY-4.0' }] },
        identifier: [{ type: 'doi', id: '10.1097/jnr.0000000000001' }],
        link: [{ type: 'fulltext', url: 'https://doaj.org/article/abc123' }]
      }
    }]
  }
};

// ------------------------------------------------ v2.0.0 literature fixtures ---
const sepsisTitle = 'Open access biomarkers in sepsis';

export const MULTI_SOURCE_FIXTURES = {
  europe_pmc: {
    resultList: {
      result: [{
        title: sepsisTitle, authorString: 'Lee A, Kim B.',
        authorList: { author: [{ fullName: 'Ann Lee', lastName: 'Lee', initials: 'A' }] },
        journalInfo: { journal: { title: 'Critical Care' } }, pubYear: '2023',
        doi: '10.1186/s13054-023-00001-1', pmid: '37000001', pmcid: 'PMC9000001',
        isOpenAccess: 'Y', license: 'CC-BY-4.0', source: 'MED', id: '37000001', citedByCount: 42
      }]
    }
  },
  preprint: {
    resultList: {
      result: [{
        title: 'Biomarker trajectories in sepsis: a preprint', authorString: 'Novak P.',
        journalInfo: { journal: { title: 'medRxiv' } }, pubYear: '2024',
        doi: '10.1101/2024.01.01.000001', pmid: null, pmcid: null,
        isOpenAccess: 'N', source: 'PPR', id: 'PPR123', citedByCount: 3, pubType: 'Preprint'
      }]
    }
  },
  openalex: {
    results: [
      {
        display_name: sepsisTitle,
        authorships: [{ author: { display_name: 'Ann Lee' } }],
        primary_location: { source: { display_name: 'Critical Care' } },
        best_oa_location: { pdf_url: 'https://europepmc.org/articles/PMC9000001', license: 'cc-by' },
        publication_year: 2023, doi: 'https://doi.org/10.1186/s13054-023-00001-1',
        open_access: { is_oa: true }, ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/37000001/', pmcid: 'PMC9000001' },
        cited_by_count: 55
      },
      {
        display_name: 'Machine learning for early warning scores',
        authorships: [{ author: { display_name: 'A. Rivera' } }],
        primary_location: { source: { display_name: 'Nature Digital Medicine' } },
        publication_year: 2024, doi: 'https://doi.org/10.1038/s41746-024-00001-1',
        open_access: { is_oa: true, oa_status: 'gold' },
        ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/38000001/' },
        cited_by_count: 120
      }
    ]
  },
  crossref: {
    message: {
      items: [
        {
          title: [sepsisTitle], author: [{ given: 'Ann', family: 'Lee' }],
          'container-title': ['Critical Care'], published: { 'date-parts': [[2023, 5, 1]] },
          DOI: '10.1186/s13054-023-00001-1', type: 'journal-article', 'is-referenced-by-count': 48
        },
        {
          title: ['Sepsis bundle compliance and outcomes'], author: [{ given: 'M', family: 'Okafor' }],
          'container-title': ['BMJ Open'], published: { 'date-parts': [[2022, 2, 1]] },
          DOI: '10.1136/bmjopen-2022-000002', type: 'journal-article', 'is-referenced-by-count': 12
        }
      ]
    }
  }
};

export const FULLTEXT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<article>
  <front><article-meta><title-group><article-title>Sepsis biomarkers &amp; outcomes</article-title></title-group>
    <abstract><p>Background: sepsis is common.</p><p>Methods: we measured biomarkers.</p></abstract>
  </article-meta></front>
  <body>
    <sec id="s1"><title>Introduction</title><p>Sepsis remains a major cause of death worldwide.</p></sec>
    <sec id="s2"><title>Methods</title>
      <p>We enrolled adults with suspected sepsis and measured biomarkers at admission. ${'The cohort was followed for ninety days and outcomes were adjudicated by two blinded clinicians. '.repeat(8)}</p>
      <sec id="s2-1"><title>Statistical analysis</title><p>We used Cox regression with robust standard errors.</p></sec>
    </sec>
    <sec id="s3"><title>Results</title><p>Higher biomarker levels were associated with mortality.</p></sec>
    <sec id="s4"><title>Discussion</title><p>These findings should be interpreted with caution.</p></sec>
  </body>
</article>`;

export const FULLTEXT_SEARCH_FIXTURE = {
  resultList: {
    result: [{
      title: 'Sepsis biomarkers & outcomes', authorString: 'Lee A.',
      journalInfo: { journal: { title: 'Critical Care' } }, pubYear: '2023',
      doi: '10.1186/s13054-023-00001-1', pmid: '37000001', pmcid: 'PMC9000001',
      isOpenAccess: 'Y', license: 'CC-BY-4.0', source: 'MED', id: '37000001'
    }]
  }
};

export const OPENALEX_GRAPH_FIXTURES = {
  focal: {
    id: 'https://openalex.org/W111', doi: 'https://doi.org/10.1186/s13054-023-00001-1',
    display_name: sepsisTitle, publication_year: 2023, cited_by_count: 42,
    primary_location: { source: { display_name: 'Critical Care' } },
    ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/37000001/' },
    referenced_works: ['https://openalex.org/W201', 'https://openalex.org/W202'],
    related_works: ['https://openalex.org/W301'],
    counts_by_year: [{ year: 2024, cited_by_count: 30 }, { year: 2025, cited_by_count: 12 }]
  },
  references: {
    results: [
      { id: 'https://openalex.org/W201', display_name: 'Reference one', publication_year: 2015, cited_by_count: 300, doi: 'https://doi.org/10.1000/ref1', primary_location: { source: { display_name: 'J1' } } },
      { id: 'https://openalex.org/W202', display_name: 'Reference two', publication_year: 2018, cited_by_count: 100, doi: 'https://doi.org/10.1000/ref2', primary_location: { source: { display_name: 'J2' } } }
    ]
  },
  cited_by: {
    results: [
      { id: 'https://openalex.org/W401', display_name: 'Citing paper one', publication_year: 2025, cited_by_count: 9, doi: 'https://doi.org/10.1000/cit1', primary_location: { source: { display_name: 'J3' } } },
      { id: 'https://openalex.org/W402', display_name: 'Citing paper two', publication_year: 2024, cited_by_count: 4, doi: 'https://doi.org/10.1000/cit2', primary_location: { source: { display_name: 'J4' } } }
    ]
  },
  related: {
    results: [
      { id: 'https://openalex.org/W301', display_name: 'Related work', publication_year: 2022, cited_by_count: 20, doi: 'https://doi.org/10.1000/rel1', primary_location: { source: { display_name: 'J5' } } }
    ]
  }
};

export const CTGOV_STUDY = {
  protocolSection: {
    identificationModule: { nctId: 'NCT01234567', briefTitle: 'Early warning scores in sepsis', officialTitle: 'A randomized trial of early warning scores in sepsis' },
    statusModule: {
      overallStatus: 'RECRUITING',
      startDateStruct: { date: '2024-01-15' },
      primaryCompletionDateStruct: { date: '2026-06-30' }
    },
    designModule: {
      phases: ['PHASE2'], studyType: 'INTERVENTIONAL',
      designInfo: { allocation: 'RANDOMIZED', maskingInfo: { masking: 'DOUBLE' } },
      enrollmentInfo: { count: 240, type: 'ACTUAL' }
    },
    conditionsModule: { conditions: ['Sepsis'] },
    armsInterventionsModule: { interventions: [{ name: 'Drug X', type: 'DRUG' }] },
    outcomesModule: { primaryOutcomes: [{ measure: '28-day mortality' }] },
    sponsorCollaboratorsModule: { leadSponsor: { name: 'Example University' } }
  }
};

export const CTGOV_SECOND_STUDY = {
  protocolSection: {
    identificationModule: { nctId: 'NCT07654321', briefTitle: 'Fluid strategy in septic shock' },
    statusModule: { overallStatus: 'COMPLETED', startDateStruct: { date: '2020-03-01' }, completionDateStruct: { date: '2022-09-01' } },
    designModule: { phases: ['PHASE3'], studyType: 'INTERVENTIONAL', enrollmentInfo: { count: 500, type: 'ACTUAL' } },
    conditionsModule: { conditions: ['Septic shock'] },
    armsInterventionsModule: { interventions: [{ name: 'Balanced crystalloid', type: 'BIOLOGICAL' }] },
    outcomesModule: { primaryOutcomes: [{ measure: '90-day mortality' }] },
    sponsorCollaboratorsModule: { leadSponsor: { name: 'Trial Group' } }
  }
};

