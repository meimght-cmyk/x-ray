import type { ScoredRow } from '../types.js';

export interface AccountStats {
  total: number;
  /** Quality score 0-100, where 100 means "every imported account looks real". */
  qualityScore: number;
  qualityTier: 'Modest' | 'Solid' | 'Outstanding';

  // Bot-label distribution
  likelyReal: number;
  review: number;
  likelyBot: number;

  // Relationship counts
  followers: number;
  following: number;
  mutuals: number;
  nonMutuals: number;

  // Decision counts
  trusted: number;
  markedBot: number;
  neverRemove: number;

  // Reason-derived signals
  emptyOrShortBio: number;
  newAccount: number;
  noPosts: number;
  defaultAvatar: number;
  suspiciousUsername: number;
  verified: number;
}

function tierFor(score: number): AccountStats['qualityTier'] {
  if (score >= 70) return 'Outstanding';
  if (score >= 40) return 'Solid';
  return 'Modest';
}

export function computeAccountStats(rows: ScoredRow[]): AccountStats {
  const total = rows.length;

  let likelyReal = 0;
  let review = 0;
  let likelyBot = 0;

  let followers = 0;
  let following = 0;
  let mutuals = 0;

  let trusted = 0;
  let markedBot = 0;
  let neverRemove = 0;

  let emptyOrShortBio = 0;
  let newAccount = 0;
  let noPosts = 0;
  let defaultAvatar = 0;
  let suspiciousUsername = 0;
  let verified = 0;

  for (const { account, score, decision } of rows) {
    if (score.label === 'likely_real') likelyReal += 1;
    else if (score.label === 'review') review += 1;
    else likelyBot += 1;

    if (account.relationship.followsMe === true) followers += 1;
    if (account.relationship.followedByMe === true) following += 1;
    if (account.relationship.mutual === true) mutuals += 1;

    if (decision.decision === 'trusted') trusted += 1;
    else if (decision.decision === 'bot') markedBot += 1;
    else if (decision.decision === 'never_remove') neverRemove += 1;

    if (account.verified === true) verified += 1;
    for (const reason of score.reasons) {
      if (reason.code === 'EMPTY_BIO') emptyOrShortBio += 1;
      else if (reason.code === 'VERY_NEW_ACCOUNT') newAccount += 1;
      else if (reason.code === 'NO_POSTS') noPosts += 1;
      else if (reason.code === 'DEFAULT_OR_LOW_QUALITY_AVATAR') defaultAvatar += 1;
      else if (reason.code === 'SUSPICIOUS_USERNAME') suspiciousUsername += 1;
    }
  }

  const nonMutuals = Math.max(0, followers - mutuals) + Math.max(0, following - mutuals);
  const qualityScore =
    total === 0 ? 0 : Math.round((likelyReal / total) * 100);

  return {
    total,
    qualityScore,
    qualityTier: tierFor(qualityScore),
    likelyReal,
    review,
    likelyBot,
    followers,
    following,
    mutuals,
    nonMutuals,
    trusted,
    markedBot,
    neverRemove,
    emptyOrShortBio,
    newAccount,
    noPosts,
    defaultAvatar,
    suspiciousUsername,
    verified,
  };
}
