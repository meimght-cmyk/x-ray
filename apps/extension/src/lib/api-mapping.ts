import type { XAccountSnapshot } from '@xray/scoring';
import type { XApiUser } from '@xray/x-api';

export type ApiListSource = 'followers' | 'following';

export interface MapOptions {
  list: ApiListSource;
  capturedAt: Date;
}

export function xApiUserToSnapshot(user: XApiUser, opts: MapOptions): XAccountSnapshot {
  const followsMe = opts.list === 'followers';
  const followedByMe = opts.list === 'following';

  const snapshot: XAccountSnapshot = {
    id: user.id,
    username: user.username,
    relationship: {
      ...(followsMe ? { followsMe } : {}),
      ...(followedByMe ? { followedByMe } : {}),
    },
    source: 'api',
    capturedAt: opts.capturedAt.toISOString(),
  };

  if (user.name !== undefined) snapshot.displayName = user.name;
  if (user.description !== undefined) snapshot.bio = user.description;
  if (user.location !== undefined) snapshot.location = user.location;
  if (user.profile_image_url !== undefined) snapshot.profileImageUrl = user.profile_image_url;
  if (user.created_at !== undefined) snapshot.createdAt = user.created_at;
  if (user.verified !== undefined) snapshot.verified = user.verified;
  if (user.protected !== undefined) snapshot.protected = user.protected;

  const m = user.public_metrics;
  if (m !== undefined) {
    if (m.followers_count !== undefined) snapshot.followersCount = m.followers_count;
    if (m.following_count !== undefined) snapshot.followingCount = m.following_count;
    if (m.tweet_count !== undefined) snapshot.postCount = m.tweet_count;
    if (m.listed_count !== undefined) snapshot.listedCount = m.listed_count;
    if (m.like_count !== undefined) snapshot.likeCount = m.like_count;
  }

  return snapshot;
}

/**
 * Merges a freshly-fetched snapshot with an existing one so cross-list
 * relationship state (followsMe + followedByMe → mutual) is preserved.
 */
export function mergeSnapshotRelationship(
  fresh: XAccountSnapshot,
  existing: XAccountSnapshot | undefined,
): XAccountSnapshot {
  if (!existing) return fresh;

  const followsMe = fresh.relationship.followsMe ?? existing.relationship.followsMe;
  const followedByMe = fresh.relationship.followedByMe ?? existing.relationship.followedByMe;
  const mutual = followsMe === true && followedByMe === true;

  return {
    ...fresh,
    relationship: {
      ...(followsMe !== undefined ? { followsMe } : {}),
      ...(followedByMe !== undefined ? { followedByMe } : {}),
      ...(mutual ? { mutual: true } : {}),
    },
  };
}
