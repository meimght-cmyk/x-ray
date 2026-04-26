import { describe, expect, it } from 'vitest';

import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

import { computeAccountStats } from './account-stats.js';
import type { ScoredRow } from '../types.js';

const NOW = '2026-04-26T00:00:00Z';

function row(opts: {
  id?: string;
  label?: BotScore['label'];
  reasons?: BotScore['reasons'];
  followsMe?: boolean;
  followedByMe?: boolean;
  mutual?: boolean;
  verified?: boolean;
  decision?: ReviewDecision['decision'];
}): ScoredRow {
  const id = opts.id ?? '1';
  const account: XAccountSnapshot = {
    id,
    username: `u${id}`,
    relationship: {
      ...(opts.followsMe !== undefined ? { followsMe: opts.followsMe } : {}),
      ...(opts.followedByMe !== undefined ? { followedByMe: opts.followedByMe } : {}),
      ...(opts.mutual !== undefined ? { mutual: opts.mutual } : {}),
    },
    source: 'manual',
    capturedAt: NOW,
    ...(opts.verified !== undefined ? { verified: opts.verified } : {}),
  };
  const score: BotScore = {
    userId: id,
    score: 0,
    label: opts.label ?? 'likely_real',
    confidence: 'high',
    reasons: opts.reasons ?? [],
    modelVersion: '0.1.0',
    scoredAt: NOW,
  };
  const decision: ReviewDecision = {
    userId: id,
    decision: opts.decision ?? 'unknown',
    updatedAt: NOW,
  };
  return { account, score, decision };
}

describe('computeAccountStats', () => {
  it('returns zeros for an empty input', () => {
    const stats = computeAccountStats([]);
    expect(stats.total).toBe(0);
    expect(stats.qualityScore).toBe(0);
    expect(stats.qualityTier).toBe('Modest');
  });

  it('counts label distribution', () => {
    const stats = computeAccountStats([
      row({ id: '1', label: 'likely_real' }),
      row({ id: '2', label: 'likely_real' }),
      row({ id: '3', label: 'review' }),
      row({ id: '4', label: 'likely_bot' }),
    ]);
    expect(stats.likelyReal).toBe(2);
    expect(stats.review).toBe(1);
    expect(stats.likelyBot).toBe(1);
    expect(stats.qualityScore).toBe(50);
    expect(stats.qualityTier).toBe('Solid');
  });

  it('labels score 70+ as Outstanding', () => {
    const rows: ScoredRow[] = [];
    for (let i = 0; i < 9; i += 1) rows.push(row({ id: `r${i}`, label: 'likely_real' }));
    rows.push(row({ id: 'b', label: 'likely_bot' }));
    const stats = computeAccountStats(rows);
    expect(stats.qualityScore).toBe(90);
    expect(stats.qualityTier).toBe('Outstanding');
  });

  it('counts relationships and decisions', () => {
    const stats = computeAccountStats([
      row({ id: '1', mutual: true, followsMe: true, followedByMe: true, decision: 'trusted' }),
      row({ id: '2', followsMe: true, decision: 'bot' }),
      row({ id: '3', followedByMe: true, decision: 'never_remove' }),
    ]);
    expect(stats.mutuals).toBe(1);
    expect(stats.followers).toBe(2);
    expect(stats.following).toBe(2);
    expect(stats.trusted).toBe(1);
    expect(stats.markedBot).toBe(1);
    expect(stats.neverRemove).toBe(1);
  });

  it('aggregates reason-derived signals', () => {
    const stats = computeAccountStats([
      row({
        id: '1',
        reasons: [
          { code: 'EMPTY_BIO', weight: 15, explanation: '' },
          { code: 'NO_POSTS', weight: 10, explanation: '' },
        ],
      }),
      row({
        id: '2',
        reasons: [{ code: 'DEFAULT_OR_LOW_QUALITY_AVATAR', weight: 10, explanation: '' }],
      }),
      row({ id: '3', verified: true }),
    ]);
    expect(stats.emptyOrShortBio).toBe(1);
    expect(stats.noPosts).toBe(1);
    expect(stats.defaultAvatar).toBe(1);
    expect(stats.verified).toBe(1);
  });
});
