import { describe, expect, it } from 'vitest';

import {
  SCORING_MODEL_VERSION,
  scoreAccount,
  type ReviewDecision,
  type XAccountSnapshot,
} from './index.js';

const NOW = new Date('2026-04-26T00:00:00Z');

function makeAccount(overrides: Partial<XAccountSnapshot> = {}): XAccountSnapshot {
  return {
    id: '999',
    username: 'baseline_real_user',
    displayName: 'Baseline',
    bio: 'A normal bio with enough characters to look human.',
    profileImageUrl: 'https://example.com/avatar.jpg',
    createdAt: '2018-01-01T00:00:00Z',
    followersCount: 500,
    followingCount: 300,
    postCount: 1200,
    verified: false,
    protected: false,
    relationship: { followsMe: false, followedByMe: false, mutual: false },
    source: 'manual',
    capturedAt: NOW.toISOString(),
    ...overrides,
  };
}

describe('scoreAccount — baseline', () => {
  it('returns likely_real with no reasons for a normal account', () => {
    const result = scoreAccount(makeAccount(), undefined, { now: NOW });
    expect(result.label).toBe('likely_real');
    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
  });

  it('exposes the model version on every result', () => {
    const result = scoreAccount(makeAccount(), undefined, { now: NOW });
    expect(result.modelVersion).toBe(SCORING_MODEL_VERSION);
    expect(SCORING_MODEL_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('clamps a flood of positive signals to <= 100', () => {
    const piledOn = makeAccount({
      bio: '',
      profileImageUrl: 'https://example.com/default_profile.png',
      username: 'user1234567890',
      followersCount: 1,
      followingCount: 8000,
      postCount: 0,
      createdAt: '2026-04-20T00:00:00Z',
    });
    const result = scoreAccount(piledOn, undefined, { now: NOW });
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.score).toBeGreaterThanOrEqual(0);
  });

  it('clamps net-negative scores to 0', () => {
    const result = scoreAccount(
      makeAccount({
        verified: true,
        relationship: { followsMe: true, followedByMe: true, mutual: true },
      }),
      undefined,
      { now: NOW },
    );
    expect(result.score).toBe(0);
    expect(result.label).toBe('likely_real');
  });
});

describe('scoreAccount — empty bio rule', () => {
  it('flags empty bio with weight 15', () => {
    const result = scoreAccount(makeAccount({ bio: '' }), undefined, { now: NOW });
    const reason = result.reasons.find((r) => r.code === 'EMPTY_BIO');
    expect(reason?.weight).toBe(15);
  });

  it('flags very short bio with reduced weight 10', () => {
    const result = scoreAccount(makeAccount({ bio: 'hi' }), undefined, { now: NOW });
    const reason = result.reasons.find((r) => r.code === 'EMPTY_BIO');
    expect(reason?.weight).toBe(10);
  });

  it('does not flag a normal-length bio', () => {
    const result = scoreAccount(makeAccount(), undefined, { now: NOW });
    expect(result.reasons.find((r) => r.code === 'EMPTY_BIO')).toBeUndefined();
  });
});

describe('scoreAccount — suspicious username rule', () => {
  it('flags user<digits> pattern', () => {
    const result = scoreAccount(makeAccount({ username: 'user8472193' }), undefined, { now: NOW });
    expect(result.reasons.map((r) => r.code)).toContain('SUSPICIOUS_USERNAME');
  });

  it('flags 6+ consecutive digits', () => {
    const result = scoreAccount(makeAccount({ username: 'foo123456bar' }), undefined, {
      now: NOW,
    });
    expect(result.reasons.map((r) => r.code)).toContain('SUSPICIOUS_USERNAME');
  });

  it('flags usernames that are more than 50% digits', () => {
    const result = scoreAccount(makeAccount({ username: 'a1234' }), undefined, { now: NOW });
    // length 5 < 6 — should NOT trigger digit-ratio rule
    expect(result.reasons.find((r) => r.code === 'SUSPICIOUS_USERNAME')).toBeUndefined();

    const longer = scoreAccount(makeAccount({ username: 'ab12345' }), undefined, { now: NOW });
    expect(longer.reasons.map((r) => r.code)).toContain('SUSPICIOUS_USERNAME');
  });

  it('does not flag a normal year-suffixed handle', () => {
    const result = scoreAccount(makeAccount({ username: 'matt2024' }), undefined, { now: NOW });
    expect(result.reasons.find((r) => r.code === 'SUSPICIOUS_USERNAME')).toBeUndefined();
  });
});

describe('scoreAccount — high following / low followers rule', () => {
  it('weights 20 when following > 5000 and ratio < 0.05', () => {
    const result = scoreAccount(
      makeAccount({ followingCount: 8000, followersCount: 50 }),
      undefined,
      { now: NOW },
    );
    const reason = result.reasons.find((r) => r.code === 'HIGH_FOLLOWING_LOW_FOLLOWERS');
    expect(reason?.weight).toBe(20);
  });

  it('weights 15 when following > 1000 with very few followers', () => {
    const result = scoreAccount(
      makeAccount({ followingCount: 2000, followersCount: 10 }),
      undefined,
      { now: NOW },
    );
    const reason = result.reasons.find((r) => r.code === 'HIGH_FOLLOWING_LOW_FOLLOWERS');
    expect(reason?.weight).toBe(15);
  });

  it('does not flag a healthy ratio', () => {
    const result = scoreAccount(
      makeAccount({ followingCount: 8000, followersCount: 4000 }),
      undefined,
      { now: NOW },
    );
    expect(
      result.reasons.find((r) => r.code === 'HIGH_FOLLOWING_LOW_FOLLOWERS'),
    ).toBeUndefined();
  });
});

describe('scoreAccount — verified reduction', () => {
  it('subtracts 20 for verified accounts', () => {
    const result = scoreAccount(makeAccount({ verified: true }), undefined, { now: NOW });
    const reason = result.reasons.find((r) => r.code === 'VERIFIED_ACCOUNT_REDUCTION');
    expect(reason?.weight).toBe(-20);
  });
});

describe('scoreAccount — mutual reduction', () => {
  it('subtracts 15 for mutual relationships', () => {
    const result = scoreAccount(
      makeAccount({
        relationship: { followsMe: true, followedByMe: true, mutual: true },
      }),
      undefined,
      { now: NOW },
    );
    const reason = result.reasons.find((r) => r.code === 'MUTUAL_REDUCTION');
    expect(reason?.weight).toBe(-15);
  });
});

describe('scoreAccount — whitelist override', () => {
  it('forces score to 0 with a single USER_WHITELISTED reason', () => {
    const decision: ReviewDecision = {
      userId: '999',
      decision: 'never_remove',
      updatedAt: NOW.toISOString(),
    };
    const result = scoreAccount(
      makeAccount({ bio: '', followingCount: 8000, followersCount: 1, postCount: 0 }),
      decision,
      { now: NOW },
    );
    expect(result.score).toBe(0);
    expect(result.label).toBe('likely_real');
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]?.code).toBe('USER_WHITELISTED');
  });
});

describe('scoreAccount — robustness to missing fields', () => {
  const minimal: XAccountSnapshot = {
    id: '1',
    username: 'sparse_user',
    relationship: {},
    source: 'manual',
    capturedAt: NOW.toISOString(),
  };

  it('does not crash when only required fields are present', () => {
    expect(() => scoreAccount(minimal, undefined, { now: NOW })).not.toThrow();
  });

  it('returns low confidence when most fields are missing', () => {
    const result = scoreAccount(minimal, undefined, { now: NOW });
    expect(result.confidence).toBe('low');
  });

  it('returns high confidence when the full set of fields is present', () => {
    const result = scoreAccount(makeAccount(), undefined, { now: NOW });
    expect(result.confidence).toBe('high');
  });
});

describe('scoreAccount — label thresholds', () => {
  it('labels a single signal (15) as likely_real', () => {
    const result = scoreAccount(makeAccount({ bio: '' }), undefined, { now: NOW });
    expect(result.score).toBe(15);
    expect(result.label).toBe('likely_real');
  });

  it('labels mid-range (40–69) as review', () => {
    const result = scoreAccount(
      makeAccount({
        bio: '',
        profileImageUrl: 'https://example.com/default_profile.png',
        followingCount: 6000,
        followersCount: 50,
      }),
      undefined,
      { now: NOW },
    );
    expect(result.score).toBeGreaterThanOrEqual(40);
    expect(result.score).toBeLessThanOrEqual(69);
    expect(result.label).toBe('review');
  });

  it('labels 70+ as likely_bot', () => {
    const result = scoreAccount(
      makeAccount({
        bio: '',
        profileImageUrl: 'https://example.com/default_profile.png',
        username: 'user12345',
        followingCount: 8000,
        followersCount: 1,
        postCount: 0,
      }),
      undefined,
      { now: NOW },
    );
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.label).toBe('likely_bot');
  });
});

describe('scoreAccount — supplementary rules', () => {
  it('flags a brand-new account with high following', () => {
    const result = scoreAccount(
      makeAccount({
        createdAt: '2026-04-20T00:00:00Z',
        followingCount: 1000,
      }),
      undefined,
      { now: NOW },
    );
    expect(result.reasons.map((r) => r.code)).toContain('VERY_NEW_ACCOUNT');
  });

  it('flags zero posts', () => {
    const result = scoreAccount(makeAccount({ postCount: 0 }), undefined, { now: NOW });
    expect(result.reasons.map((r) => r.code)).toContain('NO_POSTS');
  });

  it('flags extreme post rate', () => {
    // 200 posts in 2 days = 100 posts/day
    const result = scoreAccount(
      makeAccount({
        createdAt: '2026-04-24T00:00:00Z',
        postCount: 200,
        followingCount: 50,
      }),
      undefined,
      { now: NOW },
    );
    expect(result.reasons.map((r) => r.code)).toContain('EXTREME_POST_RATE');
  });

  it('flags default avatar URLs', () => {
    const result = scoreAccount(
      makeAccount({ profileImageUrl: 'https://abs.twimg.com/default_profile_images/default.png' }),
      undefined,
      { now: NOW },
    );
    expect(result.reasons.map((r) => r.code)).toContain('DEFAULT_OR_LOW_QUALITY_AVATAR');
  });

  it('marks protected accounts informationally without affecting score', () => {
    const result = scoreAccount(makeAccount({ protected: true }), undefined, { now: NOW });
    const reason = result.reasons.find((r) => r.code === 'PROTECTED_ACCOUNT');
    expect(reason?.weight).toBe(0);
    expect(result.score).toBe(0);
  });
});
