# SMTPing for Node.js

Official JavaScript and TypeScript SDK and command-line tool for the [SMTPing](https://smtping.com) email verification API.

- Zero dependencies, Node 18+ (uses native `fetch`)
- ESM and CommonJS, TypeScript types included
- Automatic retries that never create the same list, or charge the same check, twice
- Bulk jobs up to 100,000 addresses, with polling built in
- `smtping` CLI to verify addresses or a CSV file from the terminal

## Install

```bash
npm install @smtping/sdk
```

Create an API key in the [SMTPing dashboard](https://app.smtping.com). Pass it to the client or set `SMTPING_API_KEY`.

## Verify one address

```js
import Smtping from '@smtping/sdk';

const smtping = new Smtping({ apiKey: process.env.SMTPING_API_KEY });

const r = await smtping.verify('jane@example.com');
console.log(r.status, r.band); // "valid" "safe"
```

CommonJS works too:

```js
const { Smtping } = require('@smtping/sdk');
```

Every result carries a `band` field for simple routing:

| band | statuses | action |
| --- | --- | --- |
| `safe` | valid, alias | send |
| `avoid` | invalid, spamtrap, disposable, blacklisted, complainer, spambot, inbox_full | remove |
| `judgement` | catchall, risky, risky_legacy, unknown, role and others | your call |

The band comes from the API. If a response has none, it is derived from the status.

Three statuses that are easy to mix up:

- `catchall`: The domain accepts every address and this one could not be confirmed. Send carefully, in small batches.
- `risky`: We checked this address, but nothing proves that the mailbox exists or not. Send only to people who opened or clicked recently, in small batches. Charged like every verdict. Only unknown is free.
- `unknown`: We could not check this address this time, for example because its DNS did not answer. Unknown is free: check it again later.

New statuses can be added later. One your version does not know is passed through as is, with the band of the API.

In the `summary` of a bulk job, `risky` is the total of every address that is not valid, invalid or unknown. The `risky` status alone is counted in `riskyBreakdown.riskyVerdict`, and is already part of that total: do not add the two.

### Catch-all domains

A catch-all domain accepts every address, so most checkers stop there. SMTPing still gives many of these addresses a clear answer, valid or invalid: we call them catch-all resolved. The ones that stay `catchall` could not be confirmed.

```js
const r = await smtping.verify('jane@example.com');
if (r.catchAllDomain != null) console.log(r.catchAllDomain, r.catchAllResolved); // yes true
```

- `catchAllDomain`: `yes`, `no` or `unknown`. The domain's mail server accepts every address.
- `catchAllResolved`: true when the domain is catch-all and the address still got a clear verdict, valid or invalid. Otherwise false.
- `summary.catchAllResolvedValid` and `summary.catchAllResolvedInvalid`: how many addresses of a bulk job are catch-all resolved. They are already part of the valid and invalid counts: do not add them to a total.

All of them are missing or null for old results, and the two counts also while a list runs. That means "not known", not "no" and not 0.

## Verify a list

Small lists (up to a few hundred) with parallel single calls:

```js
const rows = await smtping.verifyMany(['a@example.com', 'b@example.com'], { concurrency: 5 });
```

Large lists as one bulk job:

```js
const job = await smtping.bulk.create(emails);         // { jobId, status }
const rows = await smtping.bulk.wait(job.jobId, {
  onProgress: (s) => console.log(s.processedEmails),
});

// or in one call
const rows2 = await smtping.bulk.run(emails);
```

Check a job later with `smtping.bulk.get(jobId)` and `smtping.bulk.results(jobId)`.

### Bulk progress / list jobs

Find a list without its job id, from any source (dashboard upload, API, MCP, n8n and the other integrations), newest first:

```js
const { items } = await smtping.listBulkJobs({ status: 'running' }); // or smtping.bulk.list(...)
for (const job of items) {
  console.log(job.fileName ?? job.source, `${job.processedEmails} of ${job.totalEmails} verified, ${job.remainingEmails} left`);
}
```

`status` is `running`, `preparing`, `succeeded` or `failed` (omit it for every job); `page` and `pageSize` (1-100, default 20) page through the list.
`smtping.bulk.get(jobId)` returns the same fields plus `summary`: while the job is Processing it holds the counts so far.
A job's `status` is `Preparing` (waiting to start), `Paused`, `Processing`, `Succeeded` or `Failed`. A preparing job has `queuePosition` (1 = next to start). A failed job's `errorMessage` is a plain reason, for example not enough credits.

### Cancel a bulk job

```js
const r = await smtping.bulk.cancel(jobId); // or: smtping cancel <job-id>
console.log(r.status, r.message);
```

What is spent stays spent. A job that never started is closed at once (status `Failed`), nothing charged. A running job
stops at its next stop point and ends `Succeeded`: the addresses already checked are in the results and charged, the
others come back as unknown (not checked) and are free. `bulk.get` and `listBulkJobs` then show `cancelled: true`.
Cancelling a finished job raises an error (409). In a team, only an admin can cancel (403 for a member).

## Threat list checks

```js
await smtping.check('spamtrap', 'jane@example.com');
// also: 'disposable', 'spambot', 'complainer'
```

## Offline check

Checks the threat lists and earlier verdicts, without an SMTP call:

```js
const r = await smtping.verifyOffline('jane@example.com');
console.log(r.status, r.reasons, r.source); // "reject" ["disposable"] "lists"
```

Credits: 1 for a reject or an earlier verdict, 0 for `unknown`. It needs 1 available credit.

## Catch-all check

Pass a domain, or an email (only its domain is checked):

```js
const r = await smtping.checkCatchall('example.com');
console.log(r.result, r.matched); // "catchall" true
```

Credits: 1 for a new answer, 0 when the answer is cached or `unknown`.

## Credits

```js
const { remaining, plan } = await smtping.credits();
```

## Errors

```js
import { AuthenticationError, InsufficientCreditsError, RateLimitError } from '@smtping/sdk';

try {
  await smtping.verify('jane@example.com');
} catch (e) {
  if (e instanceof InsufficientCreditsError) { /* top up */ }
  console.error(e.status, e.message);
}
```

Classes: `SmtpingError` (base, with `status` and `body`), `AuthenticationError`, `InsufficientCreditsError`, `RateLimitError`, `ValidationError`, `JobFailedError`, `TimeoutError`.

## Options

| option | default | |
| --- | --- | --- |
| `apiKey` | `SMTPING_API_KEY` | required |
| `baseUrl` | `https://api.smtping.com/api/v1` | |
| `timeout` | `60000` | ms per request |
| `maxRetries` | `3` | 429 and 503; for reads also network errors and every 5xx |

## CLI

```bash
npm install -g @smtping/sdk      # or run any command with npx @smtping/sdk
smtping auth login               # asks for the key, tests it, saves it
smtping verify jane@example.com john@example.org
smtping bulk contacts.csv --wait --out results.csv
smtping jobs --status running    # your bulk jobs from every source, with what is left
smtping check disposable jane@example.com
smtping offline jane@example.com
smtping catchall example.com
smtping credits
smtping raw GET /credits         # any API endpoint
```

- Output is a table in a terminal and JSON in a pipe (`--json` / `--table` to force).
- Bulk jobs ask before spending credits; add `--yes` in scripts and CI.
- `--fail-on avoid` or `--fail-on judgement` turns verdicts into exit codes.
- Shell completion: `smtping completion bash|zsh|fish|powershell`.
- The key is read from `--key`, then `SMTPING_API_KEY`, then `~/.config/smtping/config.json`.

| exit code | meaning |
| --- | --- |
| 0 | ok |
| 1 | error |
| 2 | usage error or cancelled |
| 3 | missing or invalid API key |
| 4 | not enough credits |
| 5 | rate limited |
| 10 | an address is `avoid` (with `--fail-on`) |
| 11 | an address is `judgement` (with `--fail-on judgement`) |

Full guide: [smtping.com/cli](https://smtping.com/cli)

## Links

- [API documentation](https://smtping.com/docs)
- [Pricing](https://smtping.com/pricing)
- Support: support@smtping.com
- Blog: [SMTPedia](https://smtpedia.com)

MIT License
