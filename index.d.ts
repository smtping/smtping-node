/**
 * catchall: the domain accepts every address and this one could not be confirmed.
 * risky: we checked, but nothing proves that the mailbox exists or not (charged).
 * unknown: we could not check this time (free, check again later).
 */
export type Status =
  | 'valid' | 'alias' | 'invalid' | 'catchall' | 'catch_all' | 'unknown' | 'spamtrap' | 'disposable'
  | 'blacklisted' | 'complainer' | 'spambot' | 'inbox_full' | 'risky' | 'risky_legacy' | 'role' | (string & {});

export type Band = 'safe' | 'avoid' | 'judgement';
export type CheckType = 'spamtrap' | 'disposable' | 'spambot' | 'complainer';
/** Preparing = waiting to start (never "Queued"). */
export type JobStatus = 'Preparing' | 'Paused' | 'Processing' | 'Succeeded' | 'Failed' | (string & {});

export interface VerifyResult {
  email: string;
  status: Status;
  statusDescription?: string;
  /** Decided by the API; derived from the status when a response has none. */
  band: Band;
  isDisposable?: boolean;
  isFreeDomain?: boolean;
  isRoleBasedDomain?: boolean;
  isTypos?: boolean;
  /** The domain's mail server accepts every address. Absent or null when not known (old results). */
  catchAllDomain?: 'yes' | 'no' | 'unknown' | (string & {}) | null;
  /** True when the domain is catch-all and the address still got a clear verdict, valid or invalid. Absent or null when not known. */
  catchAllResolved?: boolean | null;
  [key: string]: unknown;
}

export interface CheckResult { email: string; check: CheckType; [key: string]: unknown }
export type OfflineStatus =
  | 'reject' | 'valid' | 'alias' | 'invalid' | 'catchall' | 'inbox_full' | 'unknown' | (string & {});
export type OfflineReason =
  | 'syntax' | 'no_mx' | 'spamtrap' | 'complainer' | 'blacklisted' | 'spambot' | 'disposable' | 'typo' | 'role' | (string & {});

export interface OfflineResult {
  email: string;
  domain: string | null;
  status: OfflineStatus;
  /** Empty unless status is "reject". */
  reasons: OfflineReason[];
  source: 'lists' | 'history' | null;
  /** ISO date-time, set only when source is "history". */
  verifiedAt: string | null;
  creditsCharged: number;
  remainingCredits: number | null;
  [key: string]: unknown;
}

export interface CatchallResult {
  domain: string;
  check: 'catchall';
  result: 'catchall' | 'not_catchall' | 'unknown' | (string & {});
  /** True only when result is "catchall". */
  matched: boolean;
  source: 'smtp-probe' | 'cache' | (string & {});
  /** ISO date-time or null. */
  checkedAt: string | null;
  creditsCharged: number;
  remainingCredits: number | null;
  [key: string]: unknown;
}

export interface Credits { remaining: number; plan?: string; [key: string]: unknown }

export interface BulkSummary {
  valid?: number;
  invalid?: number;
  /** Total of everything not valid, invalid or unknown. The `risky` status alone is `riskyBreakdown.riskyVerdict`. */
  risky?: number;
  unknown?: number;
  riskyBreakdown?: Record<string, number>;
  /** Already part of `valid`. Absent or null when not known (old job, or still running). */
  catchAllResolvedValid?: number | null;
  /** Already part of `invalid`. Absent or null when not known (old job, or still running). */
  catchAllResolvedInvalid?: number | null;
  [key: string]: unknown;
}

export interface BulkJob {
  jobId: string;
  status: JobStatus;
  progress?: number;
  /** Addresses that already have a verdict. Moves while the job runs. */
  processedEmails?: number;
  /** Distinct addresses of the list; null for older jobs. */
  totalEmails?: number | null;
  /** totalEmails minus processedEmails, 0 once Succeeded; null when totalEmails is null. */
  remainingEmails?: number | null;
  /** 1 = next to start. Only while Preparing. */
  queuePosition?: number | null;
  /** Where the job was started. */
  source?: 'dashboard' | 'api' | 'mcp' | 'n8n' | 'apify' | 'mailwizz' | 'mautic' | 'zapier' | 'whmcs' | (string & {});
  /** Uploaded file name for dashboard jobs; null for API jobs. */
  fileName?: string | null;
  /**
   * Counts so far while Processing, final counts once Succeeded. Only on bulk.get.
   * `risky` is the total of everything not valid, invalid or unknown; the `risky` status alone is
   * `riskyBreakdown.riskyVerdict`, already part of that total.
   */
  summary?: BulkSummary;
  createdAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  errorMessage?: string | null;
  /** True once a cancel took effect (stopping, or ended on it). False for a job checked in full. */
  cancelled?: boolean;
  [key: string]: unknown;
}

export interface BulkCancelResult {
  jobId: string;
  /** Failed when it never started (closed at once, free), else the current status: it stops at its next stop point. */
  status: JobStatus;
  cancelled: boolean;
  message: string;
}

/** "queued" is the old name of "preparing", still accepted. */
export type BulkJobFilter = 'running' | 'preparing' | 'succeeded' | 'failed' | 'queued';

export interface ListBulkJobsOptions {
  /** running, preparing (waiting to start), succeeded or failed. Omit for every job. */
  status?: BulkJobFilter;
  /** 1-based. Default 1. */
  page?: number;
  /** 1-100. Default 20. */
  pageSize?: number;
}

export interface BulkJobList {
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  /** Newest first. Items have no summary: call bulk.get for it. */
  items: BulkJob[];
}

export interface WaitOptions {
  /** Max wait in ms. Default 30 minutes. */
  timeout?: number;
  /** First poll interval in ms, grows to 30 s. Default 5000. */
  interval?: number;
  onProgress?: (job: BulkJob) => void;
}

export interface SmtpingOptions {
  /** Defaults to process.env.SMTPING_API_KEY */
  apiKey?: string;
  baseUrl?: string;
  /** Per-request timeout in ms. Default 60000. */
  timeout?: number;
  /** Retries on 429 and 503, and for reads on network errors and every 5xx. A list or a check is never sent twice after a lost answer. Default 3. */
  maxRetries?: number;
  userAgent?: string;
}

export declare class Smtping {
  constructor(options?: SmtpingOptions | string);
  verify(email: string): Promise<VerifyResult>;
  verifyMany(emails: string[], options?: { concurrency?: number }): Promise<VerifyResult[]>;
  check(type: CheckType, email: string): Promise<CheckResult>;
  /** POST /verify/offline. 1 credit for a reject or a history verdict, 0 for unknown. */
  verifyOffline(email: string): Promise<OfflineResult>;
  /** POST /checks/catchall. A value with "@" is sent as email, otherwise as domain. 1 credit for a new answer, 0 when cached or unknown. */
  checkCatchall(domainOrEmail: string): Promise<CatchallResult>;
  credits(): Promise<Credits>;
  /** GET /verify/bulk. Every bulk job of the account (dashboard, API, MCP, integrations), newest first. */
  listBulkJobs(options?: ListBulkJobsOptions): Promise<BulkJobList>;
  readonly bulk: {
    create(emails: string[]): Promise<BulkJob>;
    /** Same as listBulkJobs. */
    list(options?: ListBulkJobsOptions): Promise<BulkJobList>;
    /** POST /verify/bulk/{jobId}/cancel. What is spent stays spent; the addresses not checked come back unknown, free. */
    cancel(jobId: string): Promise<BulkCancelResult>;
    get(jobId: string): Promise<BulkJob>;
    results(jobId: string): Promise<VerifyResult[]>;
    wait(jobId: string, options?: WaitOptions): Promise<VerifyResult[]>;
    run(emails: string[], options?: WaitOptions): Promise<VerifyResult[]>;
  };
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
}

export declare function band(status: string): Band;
export declare function isEmail(value: string): boolean;
export declare const VERSION: string;

export declare class SmtpingError extends Error { status: number; body: unknown }
export declare class AuthenticationError extends SmtpingError {}
export declare class InsufficientCreditsError extends SmtpingError {}
export declare class RateLimitError extends SmtpingError {}
export declare class ValidationError extends SmtpingError {}
export declare class JobFailedError extends SmtpingError { job: BulkJob }
export declare class TimeoutError extends SmtpingError {}

export default Smtping;
