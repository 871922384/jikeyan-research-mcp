import test from 'node:test';
import assert from 'node:assert/strict';
import * as quote from '../../src/tools/quote-hosted-reference-check.js';
import * as runJob from '../../src/tools/run-hosted-reference-check.js';
import * as job from '../../src/tools/get-hosted-reference-check-job.js';
import * as credits from '../../src/tools/get-hosted-tool-credits.js';
import {
  DEFAULT_HOSTED_BASE_URL,
  newIdempotencyKey,
  normalizeCredits,
  normalizeJob,
  normalizeQuote,
  readHostedConfig,
  redactHostedSecrets
} from '../../src/lib/hosted-tools.js';

const KEY = 'hosted-test-key-9f3c2b71';
const ENV = { JIKEYAN_TOOL_API_KEY: KEY };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const jsonResponse = payload => ({ ok: true, status: 200, json: async () => payload });

/** Recording fetch mock: every request is captured so headers can be asserted. */
function recorder(handler) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return jsonResponse(handler(String(url), options));
  };
  return { calls, fetchImpl };
}

const QUOTE_FIXTURE = {
  quote_id: 'q_2027_7f3a91',
  checkable_count: 5,
  duplicate_count: 1,
  max_points: 12,
  expires_at: '2027-01-01T00:00:00Z',
  breakdown: { verified: 3, mismatch: 1, not_found: 1 }
};

const JOB_FIXTURE = {
  job_id: 'job_2027_44b2e1',
  status: 'running',
  quote_id: 'q_2027_7f3a91',
  submitted_at: '2027-01-01T00:01:00Z',
  updated_at: '2027-01-01T00:02:00Z',
  progress: { completed: 3, total: 6 },
  points_spent: 4,
  results: [{ index: 0, status: 'verified' }],
  evidence: {
    csv_url: 'https://api.jikeyan.cn/api/v1/tools/jobs/job_2027_44b2e1/evidence.csv',
    json_url: 'https://api.jikeyan.cn/api/v1/tools/jobs/job_2027_44b2e1/evidence.json'
  }
};

const CREDITS_FIXTURE = {
  available_points: 1200,
  frozen_points: 50,
  limits: { max_points_per_job: 200, requests_per_minute: 30 }
};

// ------------------------------------------------------------ config ---
test('hosted config: key, default origin, custom origin and trailing-slash trimming', () => {
  assert.deepEqual(readHostedConfig({}), { apiKey: null, baseUrl: DEFAULT_HOSTED_BASE_URL, enabled: false });
  assert.equal(readHostedConfig(ENV).enabled, true);
  assert.equal(readHostedConfig(ENV).baseUrl, 'https://api.jikeyan.cn');
  assert.equal(readHostedConfig({ ...ENV, JIKEYAN_API_BASE_URL: 'https://api.jikeyan.cn/v2/' }).baseUrl, 'https://api.jikeyan.cn/v2');
  assert.equal(readHostedConfig({ ...ENV, JIKEYAN_API_BASE_URL: 'not-a-url' }).baseUrl, DEFAULT_HOSTED_BASE_URL);
  assert.match(newIdempotencyKey(), UUID);
});

test('hosted normalization: quote, job progress and credits without invented values', () => {
  const q = normalizeQuote(QUOTE_FIXTURE);
  assert.equal(q.quote_id, 'q_2027_7f3a91');
  assert.equal(q.checkable_count, 5);
  assert.equal(q.duplicate_count, 1);
  assert.equal(q.max_points, 12);
  assert.equal(q.dry_run, true);
  assert.equal(q.spent_points, 0);

  const normalizedJob = normalizeJob(JOB_FIXTURE);
  assert.equal(normalizedJob.progress.completed, 3);
  assert.equal(normalizedJob.progress.total, 6);
  assert.equal(normalizedJob.progress.percent, 50);
  assert.equal(normalizedJob.points_spent, 4);
  assert.deepEqual(normalizedJob.evidence, JOB_FIXTURE.evidence);

  assert.equal(normalizeJob({}).status, 'unknown');
  assert.equal(normalizeJob({}).progress.percent, null);

  const normalizedCredits = normalizeCredits(CREDITS_FIXTURE);
  assert.equal(normalizedCredits.available_points, 1200);
  assert.equal(normalizedCredits.frozen_points, 50);
  assert.equal(normalizedCredits.total_points, 1250);
  assert.equal(normalizedCredits.currency, 'points');
  assert.equal(normalizeCredits({ available_points: 7 }).total_points, null);
  assert.equal(normalizeCredits({ available_points: 7, frozen_points: 3 }).total_points, 10);
});

test('hosted redaction removes the configured key and any bearer token', () => {
  assert.equal(redactHostedSecrets(`failed with ${KEY}`, { apiKey: KEY }), 'failed with [redacted]');
  assert.equal(redactHostedSecrets('Authorization: Bearer abcdefgh12345678', {}), 'Authorization: Bearer [redacted]');
  assert.equal(redactHostedSecrets('plain message', { apiKey: KEY }), 'plain message');
});

// ------------------------------------------------------- missing key ---
test('all four hosted tools return structured guidance and never touch the network without a key', async () => {
  let fetched = 0;
  const fetchImpl = async () => {
    fetched++;
    throw new Error('network must not be reached without a key');
  };
  const outputs = [
    await quote.run({ citations: [{ doi: '10.1136/bmj.n71' }] }, { fetchImpl, env: {} }),
    await runJob.run({ quote_id: 'q_2027_7f3a91', max_points: 5, confirm_spend: true }, { fetchImpl, env: {} }),
    await job.run({ job_id: 'job_2027_44b2e1' }, { fetchImpl, env: {} }),
    await credits.run({}, { fetchImpl, env: {} })
  ];
  assert.equal(fetched, 0);
  for (const { data, markdown } of outputs) {
    assert.equal(data.available, false);
    assert.equal(data.status, 'hosted_key_not_configured');
    assert.equal(data.free_alternative.tool, 'verify_and_auto_cite');
    assert.equal(data.free_alternative.zero_auth, true);
    assert.equal(data.free_alternative.cost, 'free');
    assert.equal(data.setup.required_env[0], 'JIKEYAN_TOOL_API_KEY');
    assert.equal(data.setup.default_base_url, DEFAULT_HOSTED_BASE_URL);
    assert.match(data.message, /no credit was spent/i);
    assert.match(markdown, /^#/);
    assert.match(markdown, /verify_and_auto_cite/);
    assert.ok(!markdown.includes(KEY));
  }
});

// ------------------------------------------------------------- quote ---
test('quote_hosted_reference_check: free dry run posts citations with an Authorization header only', async () => {
  const { calls, fetchImpl } = recorder(() => QUOTE_FIXTURE);
  const { data, markdown } = await quote.run({ citations: [{ doi: '10.1136/bmj.n71' }, { title: 'Sepsis trial' }] }, { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/reference-check/quotes`);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.ok(!calls[0].url.includes(KEY), 'key must never appear in the URL');
  assert.deepEqual(JSON.parse(calls[0].options.body), { citations: [{ doi: '10.1136/bmj.n71' }, { title: 'Sepsis trial' }] });

  assert.equal(data.quote.quote_id, 'q_2027_7f3a91');
  assert.equal(data.quote.checkable_count, 5);
  assert.equal(data.quote.duplicate_count, 1);
  assert.equal(data.quote.max_points, 12);
  assert.equal(data.quote.spent_points, 0);
  assert.equal(data.hosted.dry_run, true);
  assert.match(markdown, /spent now: \*\*0\*\*/);
  assert.ok(!JSON.stringify(data).includes(KEY));
  assert.ok(!markdown.includes(KEY));
});

test('quote_hosted_reference_check: honours a custom API base URL and rejects references without identifiers', async () => {
  const { calls, fetchImpl } = recorder(() => QUOTE_FIXTURE);
  await quote.run({ citations: [{ doi: '10.1136/bmj.n71' }] }, { fetchImpl, env: { ...ENV, JIKEYAN_API_BASE_URL: 'https://api.jikeyan.cn/v2/' } });
  assert.equal(calls[0].url, 'https://api.jikeyan.cn/v2/api/v1/tools/reference-check/quotes');

  await assert.rejects(() => quote.run({ citations: [{}] }, { fetchImpl, env: ENV }), /needs at least one of doi, pmid or title/);
  assert.equal(quote.inputSchema.safeParse({ citations: [] }).success, false);
});

// --------------------------------------------------------------- run ---
test('run_hosted_reference_check: confirm_spend is a hard gate before any network call', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; return jsonResponse(JOB_FIXTURE); };

  await assert.rejects(
    () => runJob.run({ quote_id: 'q_2027_7f3a91', max_points: 5, confirm_spend: false }, { fetchImpl, env: ENV })
  );
  await assert.rejects(
    () => runJob.run({ quote_id: 'q_2027_7f3a91', max_points: 5 }, { fetchImpl, env: ENV })
  );
  await assert.rejects(
    () => runJob.run({ quote_id: 'q_2027_7f3a91', max_points: 0, confirm_spend: true }, { fetchImpl, env: ENV })
  );
  assert.equal(fetched, 0);
});

test('run_hosted_reference_check: auto UUID Idempotency-Key is forwarded and echoed, spend is explicit', async () => {
  const { calls, fetchImpl } = recorder(() => JOB_FIXTURE);
  const { data, markdown } = await runJob.run(
    { quote_id: 'q_2027_7f3a91', max_points: 12, confirm_spend: true },
    { fetchImpl, env: ENV }
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/reference-check/jobs`);
  assert.equal(calls[0].options.method, 'POST');
  assert.match(calls[0].options.headers['Idempotency-Key'], UUID);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(calls[0].options.body), { quote_id: 'q_2027_7f3a91', max_points: 12, confirm_spend: true });

  assert.equal(data.idempotency_key, calls[0].options.headers['Idempotency-Key']);
  assert.equal(data.max_points_authorized, 12);
  assert.equal(data.job.job_id, 'job_2027_44b2e1');
  assert.match(markdown, /Idempotency-Key/);
  assert.ok(!JSON.stringify(data).includes(KEY));

  const custom = await runJob.run(
    { quote_id: 'q_2027_7f3a91', max_points: 12, confirm_spend: true, idempotency_key: '3f10a1b2-4c5d-4e6f-8a9b-0c1d2e3f4a5b' },
    { fetchImpl, env: ENV }
  );
  assert.equal(custom.data.idempotency_key, '3f10a1b2-4c5d-4e6f-8a9b-0c1d2e3f4a5b');
});

// --------------------------------------------------------------- job ---
test('get_hosted_reference_check_job: free GET returns progress, results and CSV/JSON evidence', async () => {
  const { calls, fetchImpl } = recorder(() => JOB_FIXTURE);
  const { data, markdown } = await job.run({ job_id: 'job_2027_44b2e1' }, { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/jobs/job_2027_44b2e1`);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.body, undefined);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${KEY}`);

  assert.equal(data.job.status, 'running');
  assert.equal(data.job.progress.percent, 50);
  assert.equal(data.job.points_spent, 4);
  assert.equal(data.job.evidence.csv_url, JOB_FIXTURE.evidence.csv_url);
  assert.match(markdown, /3\/6 \(50%\)/);
  assert.match(markdown, /evidence\.csv|evidence/);
  assert.ok(!JSON.stringify(data).includes(KEY));
});

test('get_hosted_reference_check_job: rejects identifiers that could escape the job path', async () => {
  let fetched = 0;
  const fetchImpl = async () => { fetched++; return jsonResponse(JOB_FIXTURE); };
  await assert.rejects(() => job.run({ job_id: '../../credits' }, { fetchImpl, env: ENV }));
  await assert.rejects(() => job.run({ job_id: 'short' }, { fetchImpl, env: ENV }));
  assert.equal(fetched, 0);
});

// ----------------------------------------------------------- credits ---
test('get_hosted_tool_credits: free GET returns balances and limits without leaking the key', async () => {
  const { calls, fetchImpl } = recorder(() => CREDITS_FIXTURE);
  const { data, markdown } = await credits.run({ verbose: true }, { fetchImpl, env: ENV });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_HOSTED_BASE_URL}/api/v1/tools/credits`);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(data.credits.available_points, 1200);
  assert.equal(data.credits.frozen_points, 50);
  assert.equal(data.credits.total_points, 1250);
  assert.equal(data.credits.limits.max_points_per_job, 200);
  assert.match(markdown, /\*\*1200\*\* points/);
  assert.ok(!JSON.stringify(data).includes(KEY));
  assert.ok(!markdown.includes(KEY));
});

// --------------------------------------------------------- redaction ---
test('hosted upstream failures are reported without the key, even if the error embeds it', async () => {
  const fetchImpl = async () => { throw new Error(`HTTP 401 from ${DEFAULT_HOSTED_BASE_URL} for Bearer ${KEY}`); };
  for (const call of [
    () => quote.run({ citations: [{ doi: '10.1136/bmj.n71' }] }, { fetchImpl, env: ENV }),
    () => runJob.run({ quote_id: 'q_2027_7f3a91', max_points: 5, confirm_spend: true }, { fetchImpl, env: ENV }),
    () => job.run({ job_id: 'job_2027_44b2e1' }, { fetchImpl, env: ENV }),
    () => credits.run({}, { fetchImpl, env: ENV })
  ]) {
    await assert.rejects(call, error => {
      assert.ok(!error.message.includes(KEY), 'key leaked in error message');
      assert.match(error.message, /\[redacted\]|HTTP 401/);
      return true;
    });
  }
});
