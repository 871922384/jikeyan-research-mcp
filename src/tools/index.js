import * as recommendClinicalStat from './recommend-clinical-stat.js';
import * as calculateSampleSize from './calculate-sample-size.js';
import * as searchSciPhrasebank from './search-sci-phrasebank.js';
import * as reportingChecklist from './reporting-checklist.js';
import * as lookupDoiPmid from './lookup-doi-pmid.js';
import * as searchOpenAccess from './search-open-access.js';
import * as generateSubmissionTimeline from './generate-submission-timeline.js';
import * as generateShiftCycle from './generate-shift-cycle.js';

export const TOOLS = [
  recommendClinicalStat,
  calculateSampleSize,
  searchSciPhrasebank,
  reportingChecklist,
  lookupDoiPmid,
  searchOpenAccess,
  generateSubmissionTimeline,
  generateShiftCycle
];

export const TOOL_NAMES = TOOLS.map(t => t.name);
