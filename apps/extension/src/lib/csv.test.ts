import { describe, expect, it } from 'vitest';

import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

import { rowsToCsv } from './csv.js';
import type { ScoredRow } from '../types.js';

const NOW = new Date('2026-04-26T00:00:00Z');

function row(overrides: { account?: Partial<XAccountSnapshot>; score?: Partial<BotScore>; decision?: Partial<ReviewDecision> } = {}): ScoredRow {
  const account: XAccountSnapshot = {
    id: '1',
    username: 'demo',
    displayName: 'Demo',
    bio: 'normal bio',
    followersCount: 100,
    followingCount: 50,
    postCount: 200,
    verified: false,
    protected: false,
    relationship: { mutual: false },
    source: 'manual',
    capturedAt: NOW.toISOString(),
    ...overrides.account,
  };
  const score: BotScore = {
    userId: account.id,
    score: 0,
    label: 'likely_real',
    confidence: 'high',
    reasons: [],
    modelVersion: '0.1.0',
    scoredAt: NOW.toISOString(),
    ...overrides.score,
  };
  const decision: ReviewDecision = {
    userId: account.id,
    decision: 'unknown',
    updatedAt: NOW.toISOString(),
    ...overrides.decision,
  };
  return { account, score, decision };
}

describe('rowsToCsv', () => {
  it('emits the canonical header row', () => {
    const csv = rowsToCsv([]);
    expect(csv).toBe(
      'id,username,profileUrl,displayName,bio,followers,following,posts,verified,mutual,score,label,confidence,reasons,decision',
    );
  });

  it('joins cells with commas and rows with CRLF', () => {
    const csv = rowsToCsv([row()]);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(
      '1,demo,https://x.com/demo,Demo,normal bio,100,50,200,false,false,0,likely_real,high,,unknown',
    );
  });

  it('quotes fields containing commas, quotes, or newlines', () => {
    const csv = rowsToCsv([
      row({ account: { displayName: 'Name, with comma', bio: 'Has "quotes" inside' } }),
    ]);
    const dataLine = csv.split('\r\n')[1] ?? '';
    expect(dataLine).toContain('"Name, with comma"');
    expect(dataLine).toContain('"Has ""quotes"" inside"');
  });

  it('emits empty cells for missing optional fields', () => {
    const minimalAccount: XAccountSnapshot = {
      id: '1',
      username: 'demo',
      relationship: { mutual: false },
      source: 'manual',
      capturedAt: NOW.toISOString(),
    };
    const score: BotScore = {
      userId: '1',
      score: 0,
      label: 'likely_real',
      confidence: 'high',
      reasons: [],
      modelVersion: '0.1.0',
      scoredAt: NOW.toISOString(),
    };
    const decision: ReviewDecision = {
      userId: '1',
      decision: 'unknown',
      updatedAt: NOW.toISOString(),
    };
    const csv = rowsToCsv([{ account: minimalAccount, score, decision }]);
    const dataLine = csv.split('\r\n')[1] ?? '';
    expect(dataLine).toBe(
      '1,demo,https://x.com/demo,,,,,,,false,0,likely_real,high,,unknown',
    );
  });

  it('joins reason codes with "; "', () => {
    const csv = rowsToCsv([
      row({
        score: {
          reasons: [
            { code: 'EMPTY_BIO', weight: 15, explanation: '' },
            { code: 'NO_POSTS', weight: 10, explanation: '' },
          ],
        },
      }),
    ]);
    const dataLine = csv.split('\r\n')[1] ?? '';
    expect(dataLine).toContain('EMPTY_BIO; NO_POSTS');
  });
});
