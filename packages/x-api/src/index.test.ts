import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createXApiClient,
  XApiError,
  X_API_CLIENT_VERSION,
  type XApiClient,
  type XApiUser,
} from './index.js';

interface MockResponseInit {
  status?: number;
  json?: unknown;
  headers?: Record<string, string>;
}

function mockResponse(init: MockResponseInit = {}): Response {
  const status = init.status ?? 200;
  const body = init.json !== undefined && status !== 204 ? JSON.stringify(init.json) : null;
  const headers: Record<string, string> = init.headers ?? {};
  if (body !== null && headers['content-type'] === undefined) {
    headers['content-type'] = 'application/json';
  }
  return new Response(body, { status, headers });
}

interface FetchCall {
  url: string;
  method: string;
  headers: Headers;
}

interface FetchSpy {
  fn: typeof fetch;
  calls: FetchCall[];
}

type FetchHandler = Response | (() => Response | Promise<Response>);

function makeFetchSpy(...responses: FetchHandler[]): FetchSpy {
  const calls: FetchCall[] = [];
  let i = 0;
  const fn: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
    });
    const r = responses[i++];
    if (r === undefined) {
      throw new Error(`unexpected fetch call #${i} — no mock available`);
    }
    return typeof r === 'function' ? r() : r;
  };
  return { fn, calls };
}

const SAMPLE_USER: XApiUser = {
  id: '1',
  name: 'me',
  username: 'me',
  public_metrics: { followers_count: 100, following_count: 50 },
};

let sleepCalls: number[];
let sleepFn: (ms: number) => Promise<void>;
const FIXED_RANDOM = (): number => 0.5;

function makeClient(spy: FetchSpy, opts: { maxRetries?: number } = {}): XApiClient {
  return createXApiClient({
    bearerToken: 'test-token',
    fetch: spy.fn,
    sleep: sleepFn,
    random: FIXED_RANDOM,
    now: () => new Date('2026-04-26T00:00:00Z'),
    maxRetries: opts.maxRetries ?? 3,
    initialBackoffMs: 100,
  });
}

beforeEach(() => {
  sleepCalls = [];
  sleepFn = (ms: number) => {
    sleepCalls.push(ms);
    return Promise.resolve();
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createXApiClient', () => {
  it('exposes a client version', () => {
    expect(X_API_CLIENT_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('rejects an empty bearer token at construction time', () => {
    expect(() =>
      createXApiClient({
        bearerToken: '',
        fetch: makeFetchSpy().fn,
      }),
    ).toThrow(/bearerToken/);
  });
});

describe('getMe', () => {
  it('sends GET to /2/users/me with the bearer Authorization header', async () => {
    const spy = makeFetchSpy(mockResponse({ json: { data: SAMPLE_USER } }));
    const client = makeClient(spy);

    await client.getMe();

    expect(spy.calls).toHaveLength(1);
    expect(spy.calls[0]?.url).toContain('/2/users/me');
    expect(spy.calls[0]?.url).toContain('user.fields=');
    expect(spy.calls[0]?.method).toBe('GET');
    expect(spy.calls[0]?.headers.get('authorization')).toBe('Bearer test-token');
  });

  it('parses the user response body', async () => {
    const spy = makeFetchSpy(mockResponse({ json: { data: SAMPLE_USER } }));
    const client = makeClient(spy);

    const result = await client.getMe();

    expect(result.data.id).toBe('1');
    expect(result.data.username).toBe('me');
  });
});

describe('getFollowers / getFollowing', () => {
  it('sends pagination_token when provided', async () => {
    const spy = makeFetchSpy(
      mockResponse({
        json: { data: [SAMPLE_USER], meta: { next_token: 'next-1', result_count: 1 } },
      }),
    );
    const client = makeClient(spy);

    const result = await client.getFollowers('123', 'previous-token');

    expect(spy.calls[0]?.url).toContain('/2/users/123/followers');
    expect(spy.calls[0]?.url).toContain('pagination_token=previous-token');
    expect(result.paginationToken).toBe('next-1');
    expect(result.data).toHaveLength(1);
  });

  it('omits pagination_token when not provided', async () => {
    const spy = makeFetchSpy(mockResponse({ json: { data: [], meta: { result_count: 0 } } }));
    const client = makeClient(spy);

    await client.getFollowing('123');

    expect(spy.calls[0]?.url).not.toContain('pagination_token');
  });

  it('returns an empty data array when the API omits data', async () => {
    const spy = makeFetchSpy(mockResponse({ json: { meta: { result_count: 0 } } }));
    const client = makeClient(spy);

    const result = await client.getFollowers('123');
    expect(result.data).toEqual([]);
    expect(result.paginationToken).toBeUndefined();
  });
});

describe('unfollow', () => {
  it('sends DELETE to /2/users/{src}/following/{target}', async () => {
    const spy = makeFetchSpy(mockResponse({ status: 204 }));
    const client = makeClient(spy);

    await client.unfollow('111', '222');

    expect(spy.calls[0]?.url).toContain('/2/users/111/following/222');
    expect(spy.calls[0]?.method).toBe('DELETE');
  });

  it('returns the rate-limit info from the 204 response headers', async () => {
    const spy = makeFetchSpy(
      mockResponse({
        status: 204,
        headers: {
          'x-rate-limit-limit': '50',
          'x-rate-limit-remaining': '49',
          'x-rate-limit-reset': '1800000000',
        },
      }),
    );
    const client = makeClient(spy);

    const result = await client.unfollow('1', '2');
    expect(result.rateLimit.remaining).toBe(49);
    expect(result.rateLimit.limit).toBe(50);
    expect(result.rateLimit.resetAt?.getTime()).toBe(1800000000 * 1000);
  });
});

describe('rate limit parsing', () => {
  it('parses limit/remaining/resetAt from response headers', async () => {
    const spy = makeFetchSpy(
      mockResponse({
        json: { data: SAMPLE_USER },
        headers: {
          'x-rate-limit-limit': '15',
          'x-rate-limit-remaining': '14',
          'x-rate-limit-reset': '1700000000',
        },
      }),
    );
    const client = makeClient(spy);

    const result = await client.getMe();

    expect(result.rateLimit.limit).toBe(15);
    expect(result.rateLimit.remaining).toBe(14);
    expect(result.rateLimit.resetAt?.getTime()).toBe(1700000000 * 1000);
  });

  it('returns an empty RateLimitInfo when headers are absent', async () => {
    const spy = makeFetchSpy(mockResponse({ json: { data: SAMPLE_USER } }));
    const client = makeClient(spy);

    const result = await client.getMe();
    expect(result.rateLimit).toEqual({});
  });
});

describe('retry behaviour', () => {
  it('throws immediately on 401 without sleeping', async () => {
    const spy = makeFetchSpy(mockResponse({ status: 401, json: { title: 'Unauthorized' } }));
    const client = makeClient(spy);

    await expect(client.getMe()).rejects.toBeInstanceOf(XApiError);
    expect(spy.calls).toHaveLength(1);
    expect(sleepCalls).toHaveLength(0);
  });

  it('throws immediately on 403 without sleeping', async () => {
    const spy = makeFetchSpy(mockResponse({ status: 403, json: { title: 'Forbidden' } }));
    const client = makeClient(spy);

    const error = await client.getMe().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(XApiError);
    expect((error as XApiError).status).toBe(403);
    expect((error as XApiError).retryable).toBe(false);
    expect(sleepCalls).toHaveLength(0);
  });

  it('retries on 429 up to maxRetries then throws', async () => {
    const spy = makeFetchSpy(
      mockResponse({ status: 429, json: { title: 'Too Many Requests' } }),
      mockResponse({ status: 429, json: { title: 'Too Many Requests' } }),
      mockResponse({ status: 429, json: { title: 'Too Many Requests' } }),
      mockResponse({ status: 429, json: { title: 'Too Many Requests' } }),
    );
    const client = makeClient(spy, { maxRetries: 3 });

    await expect(client.getMe()).rejects.toMatchObject({
      status: 429,
      retryable: true,
    });
    expect(spy.calls).toHaveLength(4);
    expect(sleepCalls).toHaveLength(3);
    expect(sleepCalls.every((ms) => ms > 0)).toBe(true);
  });

  it('retries on 5xx and succeeds on a later attempt', async () => {
    const spy = makeFetchSpy(
      mockResponse({ status: 503 }),
      mockResponse({ status: 500 }),
      mockResponse({ json: { data: SAMPLE_USER } }),
    );
    const client = makeClient(spy);

    const result = await client.getMe();
    expect(result.data.id).toBe('1');
    expect(spy.calls).toHaveLength(3);
    expect(sleepCalls).toHaveLength(2);
  });

  it('caps 429 backoff to time-until-reset when reset is sooner', async () => {
    // X rate-limit reset is in seconds, so use 1 second in the future
    const headers = {
      'x-rate-limit-reset': String(
        Math.floor(new Date('2026-04-26T00:00:01Z').getTime() / 1000),
      ),
    };
    const spy = makeFetchSpy(
      mockResponse({ status: 429, headers, json: { title: 'rate limit' } }),
      mockResponse({ status: 429, headers, json: { title: 'rate limit' } }),
    );
    // initialBackoffMs of 5000 normally would sleep ≥ 5000; capped to 1000 by the reset
    const client = createXApiClient({
      bearerToken: 'test-token',
      fetch: spy.fn,
      sleep: sleepFn,
      random: FIXED_RANDOM,
      now: () => new Date('2026-04-26T00:00:00Z'),
      maxRetries: 1,
      initialBackoffMs: 5000,
    });

    await client.getMe().catch(() => undefined);
    expect(sleepCalls[0]).toBeLessThanOrEqual(1000);
    expect(sleepCalls[0]).toBeGreaterThan(0);
  });

  it('retries on a network error and surfaces it after exhausting retries', async () => {
    const throwNetwork = (): Response => {
      throw new Error('socket hang up');
    };
    const spy = makeFetchSpy(throwNetwork, throwNetwork, throwNetwork);
    const client = makeClient(spy, { maxRetries: 2 });

    const error = await client.getMe().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(XApiError);
    expect((error as XApiError).status).toBe(0);
    expect((error as XApiError).message).toMatch(/network error/);
    expect(spy.calls).toHaveLength(3);
  });
});

describe('error body parsing', () => {
  it('uses the API error detail field when present', async () => {
    const spy = makeFetchSpy(
      mockResponse({
        status: 400,
        json: { title: 'Bad Request', detail: 'invalid user.fields parameter' },
      }),
    );
    const client = makeClient(spy);

    const error = await client.getMe().catch((err: unknown) => err);
    expect((error as XApiError).message).toContain('invalid user.fields parameter');
  });

  it('falls back to a generic message when the body is not JSON', async () => {
    const spy = makeFetchSpy(new Response('<html>500</html>', { status: 500 }));
    const client = makeClient(spy, { maxRetries: 0 });

    const error = await client.getMe().catch((err: unknown) => err);
    expect((error as XApiError).message).toMatch(/X API 500/);
  });
});
