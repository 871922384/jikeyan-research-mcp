import * as recommendClinicalStat from './recommend-clinical-stat.js';
import * as calculateSampleSize from './calculate-sample-size.js';
import * as searchSciPhrasebank from './search-sci-phrasebank.js';
import * as reportingChecklist from './reporting-checklist.js';
import * as lookupDoiPmid from './lookup-doi-pmid.js';
import * as searchOpenAccess from './search-open-access.js';
import * as generateSubmissionTimeline from './generate-submission-timeline.js';
import * as generateShiftCycle from './generate-shift-cycle.js';
import * as searchOaMedicalJournals from './search-oa-medical-journals.js';
import * as get2027HolidayShiftCalendar from './get-2027-holiday-shift-calendar.js';
import * as lookupClinicalGlossary from './lookup-clinical-glossary.js';
import * as designClinicalStudyProtocol from './design-clinical-study-protocol.js';
import * as runMetaAnalysis from './run-meta-analysis.js';
import * as evaluateDiagnosticAccuracy from './evaluate-diagnostic-accuracy.js';
import * as calculateSurvivalKmLogrank from './calculate-survival-km-logrank.js';
import * as generateClinicalTable1 from './generate-clinical-table1.js';
import * as evaluateCovariateBalancePsm from './evaluate-covariate-balance-psm.js';
import * as runClinicalRegression from './run-clinical-regression.js';
import * as generateRctRandomization from './generate-rct-randomization.js';
import * as evaluateAgreementReliability from './evaluate-agreement-reliability.js';
import * as gradeEvidenceSof from './grade-evidence-sof.js';
import * as poolMultipleImputationRubin from './pool-multiple-imputation-rubin.js';
import * as adjustMultipleTestingFdr from './adjust-multiple-testing-fdr.js';
import * as analyzeCompetingRisksCif from './analyze-competing-risks-cif.js';
import * as runNetworkMetaAnalysis from './run-network-meta-analysis.js';
import * as buildPubmedClinicalQuery from './build-pubmed-clinical-query.js';
import * as generatePrisma2020Flow from './generate-prisma-2020-flow.js';
import * as evaluateModelCalibration from './evaluate-model-calibration.js';
import * as calculateClusterRctIcc from './calculate-cluster-rct-icc.js';
import * as runInterruptedTimeSeries from './run-interrupted-time-series.js';
import * as runNonparametricClinicalTest from './run-nonparametric-clinical-test.js';
import * as searchMultiSourceLiterature from './search-multi-source-literature.js';
import * as readOaPaperFulltextSlice from './read-oa-paper-fulltext-slice.js';
import * as exploreCitationGraph from './explore-citation-graph.js';
import * as verifyAndAutoCite from './verify-and-auto-cite.js';
import * as searchClinicalTrialsGov from './search-clinical-trials-gov.js';
import * as getAcademicByokStatus from './get-academic-byok-status.js';
import * as quoteHostedReferenceCheck from './quote-hosted-reference-check.js';
import * as runHostedReferenceCheck from './run-hosted-reference-check.js';
import * as getHostedReferenceCheckJob from './get-hosted-reference-check-job.js';
import * as getHostedToolCredits from './get-hosted-tool-credits.js';
import * as quoteHostedManuscriptReview from './quote-hosted-manuscript-review.js';
import * as runHostedManuscriptReview from './run-hosted-manuscript-review.js';
import * as recheckHostedManuscriptReview from './recheck-hosted-manuscript-review.js';

export const TOOLS = [
  recommendClinicalStat,
  calculateSampleSize,
  searchSciPhrasebank,
  reportingChecklist,
  lookupDoiPmid,
  searchOpenAccess,
  generateSubmissionTimeline,
  generateShiftCycle,
  searchOaMedicalJournals,
  get2027HolidayShiftCalendar,
  lookupClinicalGlossary,
  designClinicalStudyProtocol,
  runMetaAnalysis,
  evaluateDiagnosticAccuracy,
  calculateSurvivalKmLogrank,
  generateClinicalTable1,
  evaluateCovariateBalancePsm,
  runClinicalRegression,
  generateRctRandomization,
  evaluateAgreementReliability,
  gradeEvidenceSof,
  poolMultipleImputationRubin,
  adjustMultipleTestingFdr,
  analyzeCompetingRisksCif,
  runNetworkMetaAnalysis,
  buildPubmedClinicalQuery,
  generatePrisma2020Flow,
  evaluateModelCalibration,
  calculateClusterRctIcc,
  runInterruptedTimeSeries,
  runNonparametricClinicalTest,
  searchMultiSourceLiterature,
  readOaPaperFulltextSlice,
  exploreCitationGraph,
  verifyAndAutoCite,
  searchClinicalTrialsGov,
  getAcademicByokStatus,
  quoteHostedReferenceCheck,
  runHostedReferenceCheck,
  getHostedReferenceCheckJob,
  getHostedToolCredits,
  quoteHostedManuscriptReview,
  runHostedManuscriptReview,
  recheckHostedManuscriptReview
];

export const TOOL_NAMES = TOOLS.map(t => t.name);
