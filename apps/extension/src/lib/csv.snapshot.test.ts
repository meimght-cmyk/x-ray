import { describe, expect, it } from 'vitest';

import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

import { rowsToCsv } from './csv.js';
import type { ScoredRow } from '../types.js';

const NOW = '2026-04-26T00:00:00Z';

function row(
  account: Partial<XAccountSnapshot>,
  score: Partial<BotScore>,
  decision: Partial<ReviewDecision>,
): ScoredRow {
  return {
    account: {
      id: '1',
      username: 'sample',
      relationship: { mutual: false },
      source: 'manual',
      capturedAt: NOW,
      ...account,
    },
    score: {
      userId: '1',
      score: 0,
      label: 'likely_real',
      confidence: 'high',
      reasons: [],
      modelVersion: '0.1.0',
      scoredAt: NOW,
      ...score,
    },
    decision: {
      userId: '1',
      decision: 'unknown',
      updatedAt: NOW,
      ...decision,
    },
  };
}

describe('rowsToCsv snapshot', () => {
  it('matches the canonical export for a representative mix of rows', () => {
    const rows: ScoredRow[] = [
      row(
        {
          id: '1',
          username: 'real_designer',
          displayName: 'Ava — designer',
          bio: 'Product designer.',
          followersCount: 4820,
          followingCount: 612,
          postCount: 8214,
          verified: false,
          relationship: { mutual: true },
        },
        { score: 0, label: 'likely_real', confidence: 'high', reasons: [] },
        { decision: 'trusted' },
      ),
      row(
        {
          id: '2',
          username: 'crypto_news_8821',
          displayName: 'Crypto News, 24/7',
          bio: '',
          followersCount: 12,
          followingCount: 7421,
          postCount: 0,
          verified: false,
          relationship: { mutual: false },
        },
        {
          score: 70,
          label: 'likely_bot',
          confidence: 'high',
          reasons: [
            { code: 'EMPTY_BIO', weight: 15, explanation: 'Bio is empty.' },
            { code: 'HIGH_FOLLOWING_LOW_FOLLOWERS', weight: 20, explanation: 'low ratio' },
            { code: 'NO_POSTS', weight: 10, explanation: 'no posts' },
          ],
        },
        { decision: 'bot' },
      ),
      row(
        {
          id: '3',
          username: 'verified_brand',
          displayName: 'Acme "Brand"',
          bio: 'Has "quotes" and a, comma',
          followersCount: 412000,
          followingCount: 88,
          postCount: 5210,
          verified: true,
          relationship: { mutual: true },
        },
        {
          score: 0,
          label: 'likely_real',
          confidence: 'high',
          reasons: [
            { code: 'VERIFIED_ACCOUNT_REDUCTION', weight: -20, explanation: 'verified' },
            { code: 'MUTUAL_REDUCTION', weight: -15, explanation: 'mutual' },
          ],
        },
        { decision: 'never_remove' },
      ),
    ];

    expect(rowsToCsv(rows)).toMatchInlineSnapshot(`
      "id,username,profileUrl,displayName,bio,followers,following,posts,verified,mutual,score,label,confidence,reasons,decision
      1,real_designer,https://x.com/real_designer,Ava — designer,Product designer.,4820,612,8214,false,true,0,likely_real,high,,trusted
      2,crypto_news_8821,https://x.com/crypto_news_8821,"Crypto News, 24/7",,12,7421,0,false,false,70,likely_bot,high,EMPTY_BIO; HIGH_FOLLOWING_LOW_FOLLOWERS; NO_POSTS,bot
      3,verified_brand,https://x.com/verified_brand,"Acme ""Brand""","Has ""quotes"" and a, comma",412000,88,5210,true,true,0,likely_real,high,VERIFIED_ACCOUNT_REDUCTION; MUTUAL_REDUCTION,never_remove"
    `);
  });
});
