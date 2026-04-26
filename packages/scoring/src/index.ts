export type XUserId = string;

export interface XAccountSnapshot {
  id: XUserId;
  username: string;
  displayName?: string;
  bio?: string;
  location?: string;
  profileImageUrl?: string;
  createdAt?: string;

  followersCount?: number;
  followingCount?: number;
  postCount?: number;
  listedCount?: number;
  likeCount?: number;

  verified?: boolean;
  protected?: boolean;

  relationship: {
    followsMe?: boolean;
    followedByMe?: boolean;
    mutual?: boolean;
  };

  source: 'api' | 'dom' | 'csv' | 'manual';
  capturedAt: string;
}

export type ReasonCode =
  | 'EMPTY_BIO'
  | 'DEFAULT_OR_LOW_QUALITY_AVATAR'
  | 'HIGH_FOLLOWING_LOW_FOLLOWERS'
  | 'VERY_NEW_ACCOUNT'
  | 'NO_POSTS'
  | 'EXTREME_POST_RATE'
  | 'SUSPICIOUS_USERNAME'
  | 'PROTECTED_ACCOUNT'
  | 'VERIFIED_ACCOUNT_REDUCTION'
  | 'MUTUAL_REDUCTION'
  | 'USER_WHITELISTED';

export interface ScoreReason {
  code: ReasonCode;
  weight: number;
  explanation: string;
}

export type BotLabel = 'likely_real' | 'review' | 'likely_bot';

export interface BotScore {
  userId: XUserId;
  score: number;
  confidence: 'low' | 'medium' | 'high';
  label: BotLabel;
  reasons: ScoreReason[];
  modelVersion: string;
  scoredAt: string;
}

export type ReviewDecisionLabel =
  | 'unknown'
  | 'trusted'
  | 'bot'
  | 'remove_candidate'
  | 'never_remove'
  | 'unfollowed';

export interface ReviewDecision {
  userId: XUserId;
  decision: ReviewDecisionLabel;
  note?: string;
  updatedAt: string;
}

export const SCORING_MODEL_VERSION = '0.1.0';

const SHORT_BIO_THRESHOLD = 20;
const NEW_ACCOUNT_DAYS = 30;
const NEW_ACCOUNT_HIGH_FOLLOWING = 100;
const HIGH_FOLLOWING = 5000;
const HIGH_FOLLOWING_RATIO = 0.05;
const MEDIUM_FOLLOWING = 1000;
const MEDIUM_FOLLOWING_LOW_FOLLOWERS = 25;
const EXTREME_POSTS_PER_DAY = 50;
const SUSPICIOUS_DIGIT_RATIO = 0.5;
const MIN_USERNAME_FOR_DIGIT_RATIO = 6;

const DEFAULT_AVATAR_PATTERN = /(default_profile|default-avatar|defaultavatar|placeholder)/i;
const SUSPICIOUS_USER_PREFIX = /^user\d+$/i;
const SUSPICIOUS_LONG_DIGITS = /\d{6,}/;

function dayDiff(fromIso: string, to: Date): number {
  const fromMs = Date.parse(fromIso);
  if (Number.isNaN(fromMs)) return Number.POSITIVE_INFINITY;
  return (to.getTime() - fromMs) / (1000 * 60 * 60 * 24);
}

function digitRatio(s: string): number {
  if (s.length === 0) return 0;
  const digits = (s.match(/\d/g) ?? []).length;
  return digits / s.length;
}

function checkEmptyBio(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.bio === undefined) return undefined;
  const trimmed = account.bio.trim();
  if (trimmed.length === 0) {
    return { code: 'EMPTY_BIO', weight: 15, explanation: 'Bio is empty.' };
  }
  if (trimmed.length < SHORT_BIO_THRESHOLD) {
    return {
      code: 'EMPTY_BIO',
      weight: 10,
      explanation: `Bio is very short (${trimmed.length} characters).`,
    };
  }
  return undefined;
}

function checkDefaultAvatar(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.profileImageUrl === undefined) return undefined;
  if (DEFAULT_AVATAR_PATTERN.test(account.profileImageUrl)) {
    return {
      code: 'DEFAULT_OR_LOW_QUALITY_AVATAR',
      weight: 10,
      explanation: 'Profile image looks like a default/placeholder URL.',
    };
  }
  return undefined;
}

function checkSuspiciousUsername(account: XAccountSnapshot): ScoreReason | undefined {
  const u = account.username;
  if (SUSPICIOUS_USER_PREFIX.test(u)) {
    return {
      code: 'SUSPICIOUS_USERNAME',
      weight: 15,
      explanation: 'Username matches generic pattern user<digits>.',
    };
  }
  if (SUSPICIOUS_LONG_DIGITS.test(u)) {
    return {
      code: 'SUSPICIOUS_USERNAME',
      weight: 15,
      explanation: 'Username contains 6+ consecutive digits.',
    };
  }
  if (u.length >= MIN_USERNAME_FOR_DIGIT_RATIO && digitRatio(u) > SUSPICIOUS_DIGIT_RATIO) {
    return {
      code: 'SUSPICIOUS_USERNAME',
      weight: 15,
      explanation: 'Username is more than 50% digits.',
    };
  }
  return undefined;
}

function checkFollowingRatio(account: XAccountSnapshot): ScoreReason | undefined {
  const followingCount = account.followingCount;
  const followersCount = account.followersCount;
  if (followingCount === undefined) return undefined;

  if (followingCount > HIGH_FOLLOWING && followersCount !== undefined) {
    const ratio = followersCount / followingCount;
    if (ratio < HIGH_FOLLOWING_RATIO) {
      return {
        code: 'HIGH_FOLLOWING_LOW_FOLLOWERS',
        weight: 20,
        explanation: `Follows ${followingCount} but only ${followersCount} follow back (ratio ${ratio.toFixed(3)}).`,
      };
    }
  }

  if (
    followingCount > MEDIUM_FOLLOWING &&
    followersCount !== undefined &&
    followersCount < MEDIUM_FOLLOWING_LOW_FOLLOWERS
  ) {
    return {
      code: 'HIGH_FOLLOWING_LOW_FOLLOWERS',
      weight: 15,
      explanation: `Follows ${followingCount} but only ${followersCount} follow back.`,
    };
  }

  return undefined;
}

function checkNoPosts(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.postCount === 0) {
    return { code: 'NO_POSTS', weight: 10, explanation: 'Has not posted at all.' };
  }
  return undefined;
}

function checkVeryNewAccount(account: XAccountSnapshot, now: Date): ScoreReason | undefined {
  if (account.createdAt === undefined) return undefined;
  const ageDays = dayDiff(account.createdAt, now);
  if (ageDays < 0 || ageDays >= NEW_ACCOUNT_DAYS) return undefined;
  const followingCount = account.followingCount ?? 0;
  if (followingCount > NEW_ACCOUNT_HIGH_FOLLOWING) {
    return {
      code: 'VERY_NEW_ACCOUNT',
      weight: 10,
      explanation: `Account is ${Math.floor(ageDays)} days old but already follows ${followingCount}.`,
    };
  }
  return undefined;
}

function checkExtremePostRate(account: XAccountSnapshot, now: Date): ScoreReason | undefined {
  if (account.createdAt === undefined || account.postCount === undefined) return undefined;
  const ageDays = dayDiff(account.createdAt, now);
  if (ageDays <= 0 || !Number.isFinite(ageDays)) return undefined;
  const rate = account.postCount / ageDays;
  if (rate > EXTREME_POSTS_PER_DAY) {
    return {
      code: 'EXTREME_POST_RATE',
      weight: 10,
      explanation: `Posts at ${rate.toFixed(1)} per day (extreme).`,
    };
  }
  return undefined;
}

function checkProtected(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.protected === true) {
    return {
      code: 'PROTECTED_ACCOUNT',
      weight: 0,
      explanation: 'Account is protected — limited information available.',
    };
  }
  return undefined;
}

function checkVerified(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.verified === true) {
    return {
      code: 'VERIFIED_ACCOUNT_REDUCTION',
      weight: -20,
      explanation: 'Account is verified.',
    };
  }
  return undefined;
}

function checkMutual(account: XAccountSnapshot): ScoreReason | undefined {
  if (account.relationship.mutual === true) {
    return {
      code: 'MUTUAL_REDUCTION',
      weight: -15,
      explanation: 'You and this account follow each other.',
    };
  }
  return undefined;
}

function labelFor(score: number): BotLabel {
  if (score >= 70) return 'likely_bot';
  if (score >= 40) return 'review';
  return 'likely_real';
}

function confidenceFor(account: XAccountSnapshot): 'low' | 'medium' | 'high' {
  const fields = [
    account.bio,
    account.profileImageUrl,
    account.createdAt,
    account.followersCount,
    account.followingCount,
    account.postCount,
    account.verified,
  ];
  const present = fields.filter((v) => v !== undefined).length;
  if (present <= 3) return 'low';
  if (present <= 5) return 'medium';
  return 'high';
}

export interface ScoreOptions {
  now?: Date;
}

export function scoreAccount(
  account: XAccountSnapshot,
  decision?: ReviewDecision,
  options?: ScoreOptions,
): BotScore {
  const now = options?.now ?? new Date();
  const scoredAt = now.toISOString();

  if (decision?.decision === 'never_remove') {
    return {
      userId: account.id,
      score: 0,
      confidence: 'high',
      label: 'likely_real',
      reasons: [
        {
          code: 'USER_WHITELISTED',
          weight: -100,
          explanation: 'User marked this account as never_remove.',
        },
      ],
      modelVersion: SCORING_MODEL_VERSION,
      scoredAt,
    };
  }

  const checks: Array<ScoreReason | undefined> = [
    checkEmptyBio(account),
    checkDefaultAvatar(account),
    checkSuspiciousUsername(account),
    checkFollowingRatio(account),
    checkNoPosts(account),
    checkVeryNewAccount(account, now),
    checkExtremePostRate(account, now),
    checkProtected(account),
    checkVerified(account),
    checkMutual(account),
  ];

  const reasons = checks.filter((r): r is ScoreReason => r !== undefined);
  const rawScore = reasons.reduce((sum, r) => sum + r.weight, 0);
  const score = Math.max(0, Math.min(100, rawScore));

  return {
    userId: account.id,
    score,
    confidence: confidenceFor(account),
    label: labelFor(score),
    reasons,
    modelVersion: SCORING_MODEL_VERSION,
    scoredAt,
  };
}
