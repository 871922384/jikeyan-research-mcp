import { readFileSync } from 'node:fs';

const DATASETS = new URL('../../datasets/', import.meta.url);

function readJson(name) {
  return JSON.parse(readFileSync(new URL(name, DATASETS), 'utf8'));
}

function readJsonl(name) {
  return readFileSync(new URL(name, DATASETS), 'utf8')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

let cache;
function datasets() {
  if (!cache) {
    cache = {
      phrasebank: readJsonl('sci-medical-phrasebank-bilingual.jsonl'),
      decisionTree: readJson('clinical-biostatistics-decision-tree.json'),
      checklists: readJson('clinical-reporting-checklists.json'),
      shiftTemplates: readJson('shift-work-cycle-templates.json'),
      oaMedicalJournals: readJson('oa-medical-journals-7500.json'),
      publicHolidays2027: readJson('public-holidays-2027-12countries.json'),
      glossary: readJson('clinical-research-glossary-120.json'),
      studyProtocols: readJson('study-protocol-blueprints.json')
    };
  }
  return cache;
}

export const loadPhrasebank = () => datasets().phrasebank;
export const loadDecisionTree = () => datasets().decisionTree;
export const loadChecklists = () => datasets().checklists;
export const loadShiftTemplates = () => datasets().shiftTemplates;
export const loadOaMedicalJournals = () => datasets().oaMedicalJournals;
export const loadPublicHolidays2027 = () => datasets().publicHolidays2027;
export const loadGlossary = () => datasets().glossary;
export const loadStudyProtocols = () => datasets().studyProtocols;
