'use strict';
// Offline smoke test: loads both entry points and checks helpers. Run: npm test
const assert = require('assert');
const cjs = require('./index.cjs');

assert.strictEqual(cjs.band('valid'), 'safe');
assert.strictEqual(cjs.band('spamtrap'), 'avoid');
assert.strictEqual(cjs.band('catch_all'), 'judgement');
assert.strictEqual(cjs.band('no_reply'), 'avoid');
assert.strictEqual(cjs.band('risky_legacy'), 'judgement');
assert.strictEqual(cjs.band('risky'), 'judgement');
assert.strictEqual(cjs.band('a_future_status'), 'judgement');
assert.strictEqual(cjs.band('valid_catchall'), 'safe'); // retired, still in old lists

// The band of the API wins; the status is only the fallback.
const bands = async () => {
  const answer = (body) => {
    const c = new cjs.Smtping('k');
    c.request = async () => body;
    return c;
  };
  const one = async (band) => (await answer({ email: 'a@b.co', status: 'valid', band }).verify('a@b.co')).band;
  assert.strictEqual(await one('judgement'), 'judgement');
  assert.strictEqual(await one(undefined), 'safe');
  assert.strictEqual(await one('other'), 'safe');
  const rows = await answer([{ status: 'valid', band: 'judgement' }, { status: 'no_reply' }]).bulk.results('j');
  assert.deepStrictEqual(rows.map((r) => r.band), ['judgement', 'avoid']);

  // risky: kept as is, with or without a band, next to the old "risky" total of the summary.
  const risky = { email: 'a@b.co', status: 'risky', statusDescription: 'The mail server refused to relay' };
  assert.deepStrictEqual(await answer(risky).verify('a@b.co'), { ...risky, band: 'judgement' });
  assert.deepStrictEqual(await answer({ ...risky, band: 'judgement' }).verify('a@b.co'), { ...risky, band: 'judgement' });
  const summary = { valid: 1, invalid: 0, risky: 3, unknown: 1, riskyBreakdown: { catchall: 1, riskyLegacy: 1, riskyVerdict: 1 } };
  assert.deepStrictEqual((await answer({ status: 'Succeeded', summary }).bulk.get('j')).summary, summary);

  // Old list with the retired status: read as is, the band of the API wins, safe without one.
  const old = await answer([{ status: 'valid_catchall', band: 'safe' }, { status: 'valid_catchall' }, { status: 'valid_catchall', band: 'judgement' }]).bulk.results('j');
  assert.deepStrictEqual(old.map((r) => [r.status, r.band]), [['valid_catchall', 'safe'], ['valid_catchall', 'safe'], ['valid_catchall', 'judgement']]);

  // Catch-all facts: passed through, and never invented when the API does not send them.
  const facts = { email: 'a@b.co', status: 'valid', band: 'safe', catchAllDomain: 'yes', catchAllResolved: true };
  assert.deepStrictEqual(await answer(facts).verify('a@b.co'), facts);
  const without = await answer({ email: 'a@b.co', status: 'valid' }).verify('a@b.co');
  assert.ok(!('catchAllDomain' in without) && !('catchAllResolved' in without));
  const counts = { ...summary, catchAllResolvedValid: 1, catchAllResolvedInvalid: 0 };
  assert.deepStrictEqual((await answer({ status: 'Succeeded', summary: counts }).bulk.get('j')).summary, counts);
};
assert.ok(cjs.isEmail('a@b.co'));
assert.ok(!cjs.isEmail('nope'));
assert.throws(() => new cjs.Smtping({ apiKey: '' }), cjs.AuthenticationError);
assert.strictEqual(new cjs.Smtping('k').baseUrl, 'https://api.smtping.com/api/v1');

// verifyOffline and checkCatchall: path, body, validation, response unchanged.
const offlineCatchall = async () => {
  const calls = [];
  const recorder = (body) => {
    const c = new cjs.Smtping('k');
    c.request = async (method, path, payload) => { calls.push({ method, path, payload }); return body; };
    return c;
  };

  const offlineBody = {
    email: 'jane@example.com', domain: 'example.com', status: 'unknown', reasons: [],
    source: null, verifiedAt: null, creditsCharged: 0, remainingCredits: 42,
  };
  const off = await recorder(offlineBody).verifyOffline('  jane@example.com ');
  assert.deepStrictEqual(calls.pop(), { method: 'POST', path: '/verify/offline', payload: { email: 'jane@example.com' } });
  assert.deepStrictEqual(off, offlineBody);
  assert.strictEqual(off.verifiedAt, null);
  assert.ok(!('band' in off));

  const reject = { ...offlineBody, status: 'reject', reasons: ['spamtrap', 'disposable'], source: 'lists', creditsCharged: 1 };
  assert.deepStrictEqual(await recorder(reject).verifyOffline('jane@example.com'), reject);
  calls.pop();

  const catchBody = {
    domain: 'example.com', check: 'catchall', result: 'catchall', matched: true,
    source: 'smtp-probe', checkedAt: '2026-12-09T10:00:00Z', creditsCharged: 1, remainingCredits: 41,
  };
  const cd = await recorder(catchBody).checkCatchall(' example.com ');
  assert.deepStrictEqual(calls.pop(), { method: 'POST', path: '/checks/catchall', payload: { domain: 'example.com' } });
  assert.deepStrictEqual(cd, catchBody);
  assert.ok(!('band' in cd));

  await recorder(catchBody).checkCatchall('x@example.com ');
  assert.deepStrictEqual(calls.pop(), { method: 'POST', path: '/checks/catchall', payload: { email: 'x@example.com' } });

  for (const v of ['', '   ', null, undefined]) {
    await assert.rejects(recorder({}).verifyOffline(v), cjs.ValidationError);
    await assert.rejects(recorder({}).checkCatchall(v), cjs.ValidationError);
  }
  assert.strictEqual(calls.length, 0);

  // Through the real request(): no fetch on empty input, URL and JSON body on a call.
  const realFetch = global.fetch;
  const seen = [];
  global.fetch = async (url, init) => {
    seen.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify(catchBody), headers: { get: () => null } };
  };
  try {
    const c = new cjs.Smtping('k');
    await assert.rejects(c.checkCatchall(''), cjs.ValidationError);
    await assert.rejects(c.verifyOffline(''), cjs.ValidationError);
    assert.strictEqual(seen.length, 0);
    assert.deepStrictEqual(await c.checkCatchall('example.com'), catchBody);
    assert.strictEqual(seen[0].url, 'https://api.smtping.com/api/v1/checks/catchall');
    assert.strictEqual(seen[0].init.method, 'POST');
    assert.strictEqual(seen[0].init.body, JSON.stringify({ domain: 'example.com' }));
    await c.verifyOffline('jane@example.com');
    assert.strictEqual(seen[1].url, 'https://api.smtping.com/api/v1/verify/offline');
    assert.strictEqual(seen[1].init.body, JSON.stringify({ email: 'jane@example.com' }));
    assert.strictEqual(seen[1].init.headers['User-Agent'], `smtping-node/${cjs.VERSION}`);
  } finally {
    global.fetch = realFetch;
  }
};

// listBulkJobs: path and query, status checked locally, page returned unchanged.
const listJobs = async () => {
  const realFetch = global.fetch;
  const seen = [];
  const page = { page: 1, pageSize: 20, totalCount: 1, totalPages: 1, items: [{ jobId: 'j', status: 'Processing', processedEmails: 400, totalEmails: 1000, remainingEmails: 600, queuePosition: null, source: 'mcp', fileName: null }] };
  global.fetch = async (url, init) => { seen.push({ url, init }); return new Response(JSON.stringify(page), { status: 200 }); };
  try {
    const c = new cjs.Smtping('k');
    assert.deepStrictEqual(await c.listBulkJobs(), page);
    assert.strictEqual(seen[0].url, 'https://api.smtping.com/api/v1/verify/bulk?page=1&pageSize=20');
    assert.strictEqual(seen[0].init.method, 'GET');
    await c.bulk.list({ status: 'Running', page: 2, pageSize: 5 });
    assert.strictEqual(seen[1].url, 'https://api.smtping.com/api/v1/verify/bulk?status=running&page=2&pageSize=5');
    await c.listBulkJobs({ status: 'queued' }); // old name, sent as preparing
    assert.strictEqual(seen[2].url, 'https://api.smtping.com/api/v1/verify/bulk?status=preparing&page=1&pageSize=20');
    await assert.rejects(c.listBulkJobs({ status: 'done' }), cjs.ValidationError);
    assert.strictEqual(seen.length, 3);
  } finally {
    global.fetch = realFetch;
  }
};

// bulk.cancel: POST path, result returned with the job id.
const cancelJob = async () => {
  const realFetch = global.fetch;
  const seen = [];
  global.fetch = async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ jobId: 'j 1', status: 'Processing', cancelled: true, message: 'Cancelling.' }), { status: 202 });
  };
  try {
    const c = new cjs.Smtping('k');
    const r = await c.bulk.cancel('j 1');
    assert.strictEqual(seen[0].url, 'https://api.smtping.com/api/v1/verify/bulk/j%201/cancel');
    assert.strictEqual(seen[0].init.method, 'POST');
    assert.strictEqual(r.cancelled, true);
    assert.strictEqual(r.status, 'Processing');
    await assert.rejects(c.bulk.cancel(''), cjs.ValidationError);
  } finally {
    global.fetch = realFetch;
  }
};

// Nothing that can create a list or use pings is sent twice after a lost answer; reads still are.
const noDouble = async () => {
  const http = require('http');
  const cut = (req) => req.socket.destroy();
  const silent = () => {};
  const code = (n) => (req, res) => { res.writeHead(n, { 'content-type': 'application/json' }); res.end('{"error":"x"}'); };
  // How many requests the API receives when it answers like this.
  const count = async (how, call, message = /./) => {
    let calls = 0;
    const server = http.createServer((req, res) => { calls++; req.resume(); req.on('end', () => how(req, res)); });
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    try {
      await assert.rejects(call(new cjs.Smtping({ apiKey: 'k', baseUrl: `http://127.0.0.1:${server.address().port}`, timeout: 3000, maxRetries: 1 })), message);
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
    return calls;
  };
  const create = (c) => c.bulk.create(['ann@example.com']);
  await Promise.all([
    ...[cut, silent, code(500), code(502), code(504)].map(async (how) => {
      const got = await Promise.all([count(how, create), count(how, (c) => c.verify('ann@example.com')), count(how, (c) => c.bulk.get('j'))]);
      assert.deepStrictEqual(got, [1, 1, 2]);
    }),
    ...[code(429), code(503)].map(async (how) => assert.strictEqual(await count(how, create), 2)), // nothing was done: safe
    ...[cut, silent].map((how) => count(how, create, /It was not sent again/)),
  ]);
};

// The addresses of a file, through the command line itself.
const readsFiles = () => {
  const { extractEmails, decodeText } = require('./emails.cjs');
  const cases = [
    ["o'brien@example.com", ["o'brien@example.com"]],
    ["'jo@example.com', 'al@example.com'", ['jo@example.com', 'al@example.com']],
    ['"O\'Neil, Jo" <jo.o\'neil+x@example.com>', ["jo.o'neil+x@example.com"]],
    ['a@example.com|b@example.com;c@example.com\td@example.com', ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']],
    ['mailto:jo@example.com?subject=x (al@example.com).', ['jo@example.com', 'al@example.com']],
    ['\uFEFFemail\nJO_x-y@Example.com\u200B\njo_x-y@example.com', ['jo_x-y@example.com']],
    ['r&d@example.com josé@müller.example иван@почта.рф', ['r&d@example.com', 'josé@müller.example', 'иван@почта.рф']],
    ['x'.repeat(300000) + '@' + ' a@example.com', ['a@example.com']],
  ];
  for (const [text, want] of cases) assert.deepStrictEqual(extractEmails(text), want);
  const le = Buffer.from("\uFEFFName\tEmail\r\nO'Brien\to'brien@example.com\r\n", 'utf16le');
  assert.deepStrictEqual(extractEmails(decodeText(le)), ["o'brien@example.com"]);
  assert.deepStrictEqual(extractEmails(decodeText(Buffer.from(le).swap16())), ["o'brien@example.com"]);
};

readsFiles();
bands().then(noDouble).then(offlineCatchall).then(listJobs).then(cancelJob).then(() => import('./index.mjs')).then((esm) => {
  assert.strictEqual(typeof esm.Smtping.prototype.verifyOffline, 'function');
  assert.strictEqual(typeof esm.Smtping.prototype.checkCatchall, 'function');
  assert.strictEqual(typeof esm.Smtping.prototype.listBulkJobs, 'function');
  assert.strictEqual(typeof esm.default, 'function');
  assert.strictEqual(esm.Smtping, cjs.Smtping);
  console.log('ok');
});
