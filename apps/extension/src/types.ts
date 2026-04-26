import type { BotScore, ReviewDecision, XAccountSnapshot } from '@xray/scoring';

export interface ScoredRow {
  account: XAccountSnapshot;
  score: BotScore;
  decision: ReviewDecision;
}

export type FilterMode =
  | 'all'
  | 'likely_bot'
  | 'review'
  | 'likely_real'
  | 'mutual'
  | 'non_mutual'
  | 'trusted'
  | 'marked_bot'
  | 'unfollowed'
  | 'needs_action';

export type AppStatus = 'init' | 'ready' | 'error';
