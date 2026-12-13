import test from 'node:test';
import assert from 'node:assert/strict';
import * as quote from '../../src/tools/quote-hosted-manuscript-review.js';
import * as runJob from '../../src/tools/run-hosted-manuscript-review.js';
import * as recheck from '../../src/tools/recheck-hosted-manuscript-review.js';
import {
  DEMO_FINDING,
  DEMO_MANUSCRIPT,
  MANUSCRIPT_LIMITS,
  analyzeCoverage,
  manuscriptInputHash,
  redactManuscript,
  resolveServices,
  sectionKey
} from '../../src/lib/manuscript-review.js';
import { DEFAULT_HOSTED_BASE_URL } from '../../src/lib/hosted-tools.js';

const KEY = 'manuscript-test-key-7b2e4c19';
const ENV = { JIKEYAN_TOOL_API_KEY: KEY };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const BLOCKS = [
  { block_id: 'a1', section: 'Abstract', text: 'Exposure X reduced the event rate.' },
  { block_id: 'm1', section: 'Methods', text: 'We conducted a retrospective cohort study.' },
  { block_id: 'r1', section: 'Results', text: 'There were 12 events among 100 exposed and 18 among 100 unexposed participants.' },
  { block_id: 'd1', section: 'Discussion', text: 'It is worth noting that exposure X prevented these events.' }
];

const QUOTE_FIXTURE = {
  quote_id: 'q_ms_2027_9c4e21',
  artifact_id: 'art_2027_55a1bd',
  expires_at: '2027-01-01T00:00:00Z'
};

const JOB_FIXTURE = {
  job_id: 'job_ms_2027_71ab30',
  status: 'running',
  quote_id: 'q_ms_2027_9c4e21',
  artifact_id: 'art_2027_55a1bd',
  max_points: 280,
  points_spent: 0,
  retention_until: '2027-01-08T00:00:00Z',
  coverage: { complete: true },
  findings: []
};

const RECHECK_FIXTURE = {
  parent_job_id: 'job_ms_2027_71ab30',
  job_id: 'job_ms_2027_e2f901',
  status: 'completed',
  retention_until: '2027-01-08T00:00:00Z',
  points_spent: 0,
  findings: [{ finding_id: 'F1', status: 'partially_resolved' }]
};

const jsonResponse = (payload, status = 200) => ({ ok: true, status, json: async () => payload });

function recorder(handler) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const result = handler(String(url), options);
    return result && typeof result.ok === 'boolean' ? result : jsonResponse(result);
  };
  return { calls, fetchImpl };
}

const quoteArgs = (overrides = {}) => ({
  language: 'en',
  services: ['preflight'],
  blocks: BLOCKS,
  private_upload_consent: true,
  ...overrides
});

// ------------------------------------------------------------- offline ---
test('demo mode returns the synthetic demo-v1 manuscript and F1 example with zero key and zero network', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; throw new Error('demo must not touch the network'); };
  const { data, markdown } = await quote.run({ action: 'demo' }, { fetchImpl, env: {} });

  assert.equal(fetched, 0);
  assert.equal(data.offline, true);
  assert.equal(data.demo, true);
  assert.equal(data.network_calls, 0);
  assert.equal(data.spent_points, 0);
  assert.equal(data.synthetic_manuscript.id, 'demo-v1');
  assert.equal(data.synthetic_manuscript.blocks.length, 4);
  assert.equal(data.example_finding.finding_id, 'F1');
  assert.equal(data.example_finding.category, 'claim_strength');
  assert.equal(data.demo_quote.max_points, 280);
  assert.equal(data.demo_quote.quote_id, null);
  assert.match(data.demo_quote.input_hash, /^[0-9a-f]{64}$/);
  assert.equal(data.demo_quote.input_hash, manuscriptInputHash(DEMO_MANUSCRIPT.blocks, 'en'));
  assert.match(markdown, /demo-v1/);
  assert.match(markdown, /F1/);
  assert.ok(!markdown.includes(KEY));

  const byFlag = await quote.run({ demo: true }, { fetchImpl, env: {} });
  assert.equal(byFlag.data.offline, true);
  assert.equal(byFlag.data.example_finding.suggestion, DEMO_FINDING.suggestion);
});

test('all three manuscript tools return guidance, the offline demo and zero-auth note without a key', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; throw new Error('no network without a key'); };
  const outputs = [
    await quote.run(quoteArgs(), { fetchImpl, env: {} }),
    await runJob.run({ quote_id: 'q_ms_2027_9c4e21', max_points: 280, private_upload_consent: true, confirm_spend: true }, { fetchImpl, env: {} }),
    await recheck.run({ parent_job_id: 'job_ms_2027_71ab30' }, { fetchImpl, env: {} })
  ];
  assert.equal(fetched, 0);
  for (const { data, markdown } of outputs) {
    assert.equal(data.available, false);
    assert.equal(data.status, 'hosted_key_not_configured');
    assert.equal(data.offline_demo.requires_key, false);
    assert.equal(data.offline_demo.arguments.action, 'demo');
    assert.equal(data.free_zero_auth.tool_count, 37);
    assert.match(data.message, /no manuscript text was uploaded/i);
    assert.match(markdown, /offline free demo/i);
    assert.match(markdown, /zero-auth/i);
    assert.ok(!markdown.includes(KEY));
  }
});

// -------------------------------------------------------------- quote ---
test('quote: local validation covers language, length, consent, coverage and service shape before any network', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; return jsonResponse(QUOTE_FIXTURE); };

  await assert.rejects(
    () => quote.run(quoteArgs({ private_upload_consent: false }), { fetchImpl, env: ENV }),
    /consent_required/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ services: ['blind_review'], blocks: BLOCKS.filter(b => b.section === 'Abstract') }), { fetchImpl, env: ENV }),
    /coverage_incomplete.*results/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ language: 'en', services: ['voice'], blocks: [{ block_id: 'a1', section: 'Abstract', text: 'word '.repeat(MANUSCRIPT_LIMITS.english_words + 1) }] }), { fetchImpl, env: ENV }),
    /length_exceeded.*6000/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ language: 'mixed', services: ['voice'], blocks: [
      { block_id: 'a1', section: 'Abstract', text: 'word '.repeat(4000) },
      { block_id: 'r1', section: 'Results', text: '研'.repeat(6000) }
    ] }), { fetchImpl, env: ENV }),
    /length_exceeded.*share/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ services: ['voice'], artifact_pages: 31 }), { fetchImpl, env: ENV }),
    /length_exceeded.*30-page/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ services: ['preflight', 'reader'] }), { fetchImpl, env: ENV }),
    /services must be exactly one/
  );
  await assert.rejects(
    () => quote.run(quoteArgs({ services: ['reader', 'reader'] }), { fetchImpl, env: ENV }),
    /must not repeat/
  );
  assert.equal(quote.inputSchema.safeParse(quoteArgs({ language: 'fr' })).success, false);
  assert.equal(quote.inputSchema.safeParse(quoteArgs({ blocks: [] })).success, false);
  assert.equal(fetched, 0);
});

test('quote: free preflight dry run posts blocks in the body only and returns local allocation and hash', async () => {
  const { calls, fetchImpl } = recorder(() => QUOTE_FIXTURE);
  const { data, markdown } = await quote.run(quoteArgs(), { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/manuscript-review/quotes`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);
  assert.ok(!calls[0].url.includes(BLOCKS[0].text), 'manuscript text must never appear in the URL');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.private_upload_consent, true);
  assert.equal(body.input_hash, manuscriptInputHash(BLOCKS, 'en'));
  assert.deepEqual(body.blocks, BLOCKS);

  assert.equal(data.quote.quote_id, 'q_ms_2027_9c4e21');
  assert.equal(data.quote.artifact_id, 'art_2027_55a1bd');
  assert.equal(data.quote.input_hash, body.input_hash);
  assert.deepEqual(data.quote.allocation, { reader: 18, voice: 44, reporting: 60, blind_review: 158 });
  assert.equal(data.quote.max_points, 280);
  assert.equal(data.quote.spent_points, 0);
  assert.equal(data.quote.dry_run, true);
  assert.equal(data.quote.coverage.complete, true);
  assert.equal(data.quote.coverage.english_words > 0, true);
  assert.match(markdown, /spent now: \*\*0\*\*/);
  assert.match(markdown, /280/);
  assert.ok(!JSON.stringify(data).includes(KEY));
  assert.ok(!markdown.includes(KEY));
});

test('quote: single services keep their own price and required coverage', async () => {
  const { calls, fetchImpl } = recorder(() => QUOTE_FIXTURE);
  const blind = await quote.run(quoteArgs({ services: ['blind_review'] }), { fetchImpl, env: ENV });
  assert.deepEqual(blind.data.quote.allocation, { blind_review: 180 });
  assert.equal(blind.data.quote.max_points, 180);
  assert.equal(blind.data.quote.bundle, null);

  const reporting = await quote.run(quoteArgs({ services: ['reporting'] }), { fetchImpl, env: ENV });
  assert.deepEqual(reporting.data.quote.allocation, { reporting: 70 });
  assert.equal(calls.length, 2);

  const resolved = resolveServices(['preflight']);
  assert.equal(resolved.max_points, 280);
  assert.deepEqual(resolved.services, ['reader', 'voice', 'reporting', 'blind_review']);
});

// ---------------------------------------------------------------- run ---
test('run: consent and spend literals are hard gates before any network call', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; return jsonResponse(JOB_FIXTURE); };

  await assert.rejects(() => runJob.run({ quote_id: 'q_ms_2027_9c4e21', max_points: 280, confirm_spend: true }, { fetchImpl, env: ENV }));
  await assert.rejects(() => runJob.run({ quote_id: 'q_ms_2027_9c4e21', max_points: 280, private_upload_consent: true, confirm_spend: false }, { fetchImpl, env: ENV }));
  await assert.rejects(() => runJob.run({ quote_id: 'q_ms_2027_9c4e21', max_points: 280, private_upload_consent: false, confirm_spend: true }, { fetchImpl, env: ENV }));
  await assert.rejects(() => runJob.run({ quote_id: 'q_ms_2027_9c4e21', max_points: 0, private_upload_consent: true, confirm_spend: true }, { fetchImpl, env: ENV }));
  assert.equal(fetched, 0);
});

test('run: posts only the quote reference, consent and ceiling with an automatic Idempotency-Key', async () => {
  const { calls, fetchImpl } = recorder(() => JOB_FIXTURE);
  const { data, markdown } = await runJob.run({
    quote_id: 'q_ms_2027_9c4e21',
    max_points: 280,
    private_upload_consent: true,
    confirm_spend: true,
    artifact_id: 'art_2027_55a1bd',
    input_hash: manuscriptInputHash(BLOCKS, 'en')
  }, { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/manuscript-review/jobs`);
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[0].options.headers['Idempotency-Key'], UUID);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.quote_id, 'q_ms_2027_9c4e21');
  assert.equal(body.max_points, 280);
  assert.equal(body.private_upload_consent, true);
  assert.equal(body.confirm_spend, true);
  assert.equal(body.artifact_id, 'art_2027_55a1bd');
  assert.equal(body.blocks, undefined, 'run must not retransmit manuscript text');
  assert.equal(body.text, undefined);

  assert.equal(data.max_points_authorized, 280);
  assert.equal(data.idempotency_key, calls[0].options.headers['Idempotency-Key']);
  assert.equal(data.job.job_id, 'job_ms_2027_71ab30');
  assert.match(markdown, /Idempotency-Key/);
  assert.ok(!JSON.stringify(data).includes(KEY));
});

// ------------------------------------------------------------ recheck ---
test('recheck: free retention diff and paid recheck differ only by confirm_spend', async () => {
  const { calls, fetchImpl } = recorder(() => RECHECK_FIXTURE);
  const free = await recheck.run({ parent_job_id: 'job_ms_2027_71ab30' }, { fetchImpl, env: ENV });
  assert.equal(free.data.mode, 'free_retention_diff');
  assert.equal(free.data.confirm_spend, false);
  assert.equal(JSON.parse(calls[0].options.body).confirm_spend, false);
  assert.equal(JSON.parse(calls[0].options.body).blocks, undefined);

  const paid = await recheck.run({
    parent_job_id: 'job_ms_2027_71ab30',
    language: 'en',
    blocks: [{ block_id: 'a1', section: 'Abstract', text: 'Exposure X was associated with a lower observed event rate.' }],
    confirm_spend: true
  }, { fetchImpl, env: ENV });
  assert.equal(paid.data.mode, 'paid_recheck');
  assert.equal(calls[1].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/manuscript-review/recheck`);
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.confirm_spend, true);
  assert.equal(body.blocks.length, 1);
  assert.match(body.current_input_hash, /^[0-9a-f]{64}$/);
  assert.ok(!calls[1].url.includes('associated with a lower observed event rate'));
  assert.match(paid.markdown, /paid_recheck/);
});

test('recheck: delete_artifact uses a manuscript-free DELETE path and tolerates 204', async () => {
  const { calls, fetchImpl } = recorder(() => jsonResponse({}, 204));
  const { data, markdown } = await recheck.run({ action: 'delete_artifact', artifact_id: 'art_2027_55a1bd' }, { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/manuscript-review/artifacts/art_2027_55a1bd`);
  assert.equal(calls[0].options.method, 'DELETE');
  assert.equal(calls[0].options.body, undefined);
  assert.equal(data.deleted, true);
  assert.equal(data.artifact_id, 'art_2027_55a1bd');
  assert.match(markdown, /deleted/);
});

test('recheck: missing identifiers and path-escaping artifact ids are rejected offline', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; return jsonResponse(RECHECK_FIXTURE); };
  await assert.rejects(() => recheck.run({}, { fetchImpl, env: ENV }), /parent_job_id_required/);
  await assert.rejects(() => recheck.run({ action: 'delete_artifact' }, { fetchImpl, env: ENV }), /artifact_id_required/);
  assert.equal(recheck.inputSchema.safeParse({ action: 'delete_artifact', artifact_id: '../../credits' }).success, false);
  assert.equal(recheck.inputSchema.safeParse({ action: 'delete_artifact', artifact_id: 'short' }).success, false);
  assert.equal(fetched, 0);
});

// -------------------------------------------------- privacy / redaction ---
test('upstream failures never echo the hosted key or the manuscript text', async () => {
  const fetchImpl = async () => {
    throw new Error(`HTTP 500 for Bearer ${KEY} while sending ${BLOCKS[2].text}`);
  };
  await assert.rejects(
    () => quote.run(quoteArgs(), { fetchImpl, env: ENV }),
    error => {
      assert.ok(!error.message.includes(KEY), 'key leaked');
      assert.ok(!error.message.includes(BLOCKS[2].text), 'manuscript text leaked');
      assert.match(error.message, /\[redacted\]/);
      return true;
    }
  );
  await assert.rejects(
    () => recheck.run({
      parent_job_id: 'job_ms_2027_71ab30',
      blocks: [{ block_id: 'a1', section: 'Abstract', text: BLOCKS[2].text }]
    }, { fetchImpl, env: ENV }),
    error => {
      assert.ok(!error.message.includes(KEY));
      assert.ok(!error.message.includes(BLOCKS[2].text));
      return true;
    }
  );
});

test('redaction helper and input hashing are deterministic', () => {
  assert.equal(redactManuscript(`before ${BLOCKS[0].text} after`, BLOCKS), 'before [manuscript redacted] after');
  assert.equal(redactManuscript('short note', [{ text: 'tiny' }]), 'short note');
  const a = manuscriptInputHash(BLOCKS, 'en');
  assert.equal(a, manuscriptInputHash(BLOCKS, 'en'));
  assert.notEqual(a, manuscriptInputHash([{ ...BLOCKS[0], text: 'different' }], 'en'));
  assert.notEqual(a, manuscriptInputHash(BLOCKS, 'zh'));
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('section labels and coverage recognise English and Chinese headings', () => {
  assert.equal(sectionKey('Abstract'), 'abstract');
  assert.equal(sectionKey('摘要'), 'abstract');
  assert.equal(sectionKey('Materials and Methods'), 'methods');
  assert.equal(sectionKey('方法与材料'), 'methods');
  assert.equal(sectionKey('Results'), 'results');
  assert.equal(sectionKey('结果'), 'results');
  assert.equal(sectionKey('Discussion'), 'discussion');
  assert.equal(sectionKey('讨论'), 'discussion');
  const coverage = analyzeCoverage([
    { section: '摘要', text: '本研究共纳入 100 例患者。' },
    { section: '结果', text: '两组事件数分别为 12 和 18。' }
  ]);
  assert.equal(coverage.present.has('abstract'), true);
  assert.equal(coverage.present.has('results'), true);
  assert.equal(coverage.counts.chinese_characters > 0, true);
});
