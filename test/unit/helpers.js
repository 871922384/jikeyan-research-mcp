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
