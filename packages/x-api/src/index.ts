export const X_API_CLIENT_VERSION = '0.1.0';

const DEFAULT_BASE_URL = 'https://api.twitter.com';
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_INITIAL_BACKOFF_MS = 1000;
const DEFAULT_MAX_RESULTS = 1000;

const USER_FIELDS = [
  'id',
  'name',
  'username',
  'description',
  'location',
  'verified',
  'protected',
  'created_at',
  'profile_image_url',
  'public_metrics',
].join(',');

export interface XApiUser {
  id: string;
  name: string;
  username: string;
  description?: string;
  location?: string;
  verified?: boolean;
  protected?: boolean;
  created_at?: string;
  profile_image_url?: string;
  public_metrics?: {
    followers_count?: number;
    following_count?: number;
    tweet_count?: number;
    listed_count?: number;
    like_count?: number;
  };
}

export interface RateLimitInfo {
  limit?: number;
  remaining?: number;
  resetAt?: Date;
}

export interface XApiPagedResult<T> {
  data: T[];
  paginationToken?: string;
  rateLimit: RateLimitInfo;
}

export interface XApiResult<T> {
  data: T;
  rateLimit: RateLimitInfo;
}

export interface XApiClient {
  getMe(): Promise<XApiResult<XApiUser>>;
  getFollowers(userId: string, paginationToken?: string): Promise<XApiPagedResult<XApiUser>>;
  getFollowing(userId: string, paginationToken?: string): Promise<XApiPagedResult<XApiUser>>;
  unfollow(sourceUserId: string, targetUserId: string): Promise<{ rateLimit: RateLimitInfo }>;
}

export interface XApiErrorOptions {
  status: number;
  code?: string;
  retryable: boolean;
  rateLimit?: RateLimitInfo;
}

export class XApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly retryable: boolean;
  readonly rateLimit: RateLimitInfo | undefined;

  constructor(message: string, options: XApiErrorOptions) {
    super(message);
    this.name = 'XApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryable = options.retryable;
    this.rateLimit = options.rateLimit;
  }
}

export interface XApiClientOptions {
  bearerToken: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  maxRetries?: number;
  initialBackoffMs?: number;
  /** Injected for testability. Defaults to setTimeout-based sleep. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected for testability. Defaults to Math.random. */
  random?: () => number;
  /** Injected for testability. Defaults to Date.now(). */
  now?: () => Date;
  /** Override max_results query parameter (default 1000). */
  maxResultsPerPage?: number;
}

export function createXApiClient(options: XApiClientOptions): XApiClient {
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const initialBackoff = options.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const now = options.now ?? (() => new Date());
  const maxResults = options.maxResultsPerPage ?? DEFAULT_MAX_RESULTS;

  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available. Pass options.fetch.');
  }
  if (options.bearerToken.length === 0) {
    throw new Error('bearerToken must not be empty.');
  }

  async function performRequest<T>(
    method: string,
    path: string,
    query?: Record<string, string | undefined>,
  ): Promise<{ body: T; rateLimit: RateLimitInfo }> {
    const url = new URL(path, baseUrl);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined) url.searchParams.set(k, v);
      }
    }

    const requestUrl = url.toString();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.bearerToken}`,
      'Content-Type': 'application/json',
    };

    let lastError: XApiError | undefined;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetchImpl(requestUrl, { method, headers });
        const rateLimit = parseRateLimit(response.headers);

        if (response.ok) {
          if (response.status === 204) {
            return { body: undefined as T, rateLimit };
          }
          const body = (await response.json()) as T;
          return { body, rateLimit };
        }

        const retryable = response.status === 429 || response.status >= 500;
        const { message, code } = await readErrorBody(response);
        const apiError = new XApiError(message, {
          status: response.status,
          ...(code !== undefined ? { code } : {}),
          retryable,
          rateLimit,
        });

        if (!retryable || attempt >= maxRetries) {
          throw apiError;
        }

        lastError = apiError;
        await sleep(computeBackoff(initialBackoff, attempt, random, rateLimit, now()));
      } catch (err) {
        if (err instanceof XApiError) {
          throw err;
        }
        const message = err instanceof Error ? err.message : 'network error';
        if (attempt >= maxRetries) {
          throw new XApiError(`network error: ${message}`, {
            status: 0,
            retryable: true,
          });
        }
        lastError = new XApiError(`network error: ${message}`, {
          status: 0,
          retryable: true,
        });
        await sleep(computeBackoff(initialBackoff, attempt, random));
      }
    }

    throw lastError ?? new XApiError('exhausted retries', { status: 0, retryable: true });
  }

  return {
    async getMe() {
      const { body, rateLimit } = await performRequest<{ data: XApiUser }>(
        'GET',
        '/2/users/me',
        { 'user.fields': USER_FIELDS },
      );
      return { data: body.data, rateLimit };
    },
    async getFollowers(userId, paginationToken) {
      const query: Record<string, string | undefined> = {
        'user.fields': USER_FIELDS,
        max_results: String(maxResults),
      };
      if (paginationToken !== undefined) query['pagination_token'] = paginationToken;
      const { body, rateLimit } = await performRequest<{
        data?: XApiUser[];
        meta?: { next_token?: string; result_count?: number };
      }>('GET', `/2/users/${encodeURIComponent(userId)}/followers`, query);
      return {
        data: body.data ?? [],
        ...(body.meta?.next_token !== undefined
          ? { paginationToken: body.meta.next_token }
          : {}),
        rateLimit,
      };
    },
    async getFollowing(userId, paginationToken) {
      const query: Record<string, string | undefined> = {
        'user.fields': USER_FIELDS,
        max_results: String(maxResults),
      };
      if (paginationToken !== undefined) query['pagination_token'] = paginationToken;
      const { body, rateLimit } = await performRequest<{
        data?: XApiUser[];
        meta?: { next_token?: string; result_count?: number };
      }>('GET', `/2/users/${encodeURIComponent(userId)}/following`, query);
      return {
        data: body.data ?? [],
        ...(body.meta?.next_token !== undefined
          ? { paginationToken: body.meta.next_token }
          : {}),
        rateLimit,
      };
    },
    async unfollow(sourceUserId, targetUserId) {
      const { rateLimit } = await performRequest<void>(
        'DELETE',
        `/2/users/${encodeURIComponent(sourceUserId)}/following/${encodeURIComponent(targetUserId)}`,
      );
      return { rateLimit };
    },
  };
}

function parseRateLimit(headers: Headers): RateLimitInfo {
  const info: RateLimitInfo = {};
  const limit = headers.get('x-rate-limit-limit');
  if (limit !== null) {
    const n = Number(limit);
    if (Number.isFinite(n)) info.limit = n;
  }
  const remaining = headers.get('x-rate-limit-remaining');
  if (remaining !== null) {
    const n = Number(remaining);
    if (Number.isFinite(n)) info.remaining = n;
  }
  const reset = headers.get('x-rate-limit-reset');
  if (reset !== null) {
    const n = Number(reset);
    if (Number.isFinite(n)) info.resetAt = new Date(n * 1000);
  }
  return info;
}

interface ErrorBody {
  message: string;
  code?: string;
}

async function readErrorBody(response: Response): Promise<ErrorBody> {
  try {
    const body = (await response.json()) as {
      title?: string;
      detail?: string;
      errors?: Array<{ code?: string; message?: string }>;
    };
    const fallback = `X API ${response.status}`;
    const message =
      body.detail ?? body.title ?? body.errors?.[0]?.message ?? fallback;
    const code = body.errors?.[0]?.code;
    return code !== undefined ? { message, code } : { message };
  } catch {
    return { message: `X API ${response.status}` };
  }
}

function computeBackoff(
  initialMs: number,
  attempt: number,
  random: () => number,
  rateLimit?: RateLimitInfo,
  currentTime?: Date,
): number {
  const exp = initialMs * Math.pow(2, attempt);
  const jitter = exp * (random() * 0.5 - 0.25);
  const computed = Math.max(0, exp + jitter);

  if (rateLimit?.resetAt !== undefined && currentTime !== undefined) {
    const untilReset = rateLimit.resetAt.getTime() - currentTime.getTime();
    if (untilReset > 0 && untilReset < computed) {
      return untilReset;
    }
  }

  return computed;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
