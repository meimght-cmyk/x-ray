import { describe, expect, it } from 'vitest';

import type { XAccountSnapshot } from '@xray/scoring';
import type { XApiUser } from '@xray/x-api';

import { mergeSnapshotRelationship, xApiUserToSnapshot } from './api-mapping.js';

const NOW = new Date('2026-04-26T00:00:00Z');

const sampleUser: XApiUser = {
  id: '99',
  username: 'sample_user',
  name: 'Sample User',
  description: 'a normal bio',
  location: 'Berlin',
  profile_image_url: 'https://example.com/avatar.jpg',
  created_at: '2018-01-01T00:00:00Z',
  verified: false,
  protected: false,
  public_metrics: {
    followers_count: 500,
    following_count: 200,
    tweet_count: 1200,
    listed_count: 5,
    like_count: 8000,
  },
};

describe('xApiUserToSnapshot', () => {
  it('maps the X API shape to XAccountSnapshot, marking followsMe when from followers list', () => {
    const snap = xApiUserToSnapshot(sampleUser, { list: 'followers', capturedAt: NOW });
    expect(snap.id).toBe('99');
    expect(snap.username).toBe('sample_user');
    expect(snap.displayName).toBe('Sample User');
    expect(snap.bio).toBe('a normal bio');
    expect(snap.followersCount).toBe(500);
    expect(snap.relationship.followsMe).toBe(true);
    expect(snap.relationship.followedByMe).toBeUndefined();
    expect(snap.source).toBe('api');
  });

  it('marks followedByMe when from following list', () => {
    const snap = xApiUserToSnapshot(sampleUser, { list: 'following', capturedAt: NOW });
    expect(snap.relationship.followedByMe).toBe(true);
    expect(snap.relationship.followsMe).toBeUndefined();
  });

  it('omits optional fields the API did not return rather than setting them to undefined', () => {
    const minimal: XApiUser = { id: '1', username: 'minimal', name: 'Min' };
    const snap = xApiUserToSnapshot(minimal, { list: 'followers', capturedAt: NOW });
    expect('bio' in snap).toBe(false);
    expect('verified' in snap).toBe(false);
    expect('followersCount' in snap).toBe(false);
  });
});

describe('mergeSnapshotRelationship', () => {
  it('returns the fresh snapshot unchanged when no existing record', () => {
    const fresh = xApiUserToSnapshot(sampleUser, { list: 'followers', capturedAt: NOW });
    const merged = mergeSnapshotRelationship(fresh, undefined);
    expect(merged).toBe(fresh);
  });

  it('combines followsMe + followedByMe into mutual=true', () => {
    const followersImport = xApiUserToSnapshot(sampleUser, {
      list: 'followers',
      capturedAt: NOW,
    });
    const existing: XAccountSnapshot = {
      id: '99',
      username: 'sample_user',
      relationship: { followedByMe: true },
      source: 'api',
      capturedAt: NOW.toISOString(),
    };
    const merged = mergeSnapshotRelationship(followersImport, existing);
    expect(merged.relationship.followsMe).toBe(true);
    expect(merged.relationship.followedByMe).toBe(true);
    expect(merged.relationship.mutual).toBe(true);
  });

  it('preserves the existing direction when the new import only knows the opposite', () => {
    const followingImport = xApiUserToSnapshot(sampleUser, {
      list: 'following',
      capturedAt: NOW,
    });
    const existing: XAccountSnapshot = {
      id: '99',
      username: 'sample_user',
      relationship: { followsMe: true },
      source: 'api',
      capturedAt: NOW.toISOString(),
    };
    const merged = mergeSnapshotRelationship(followingImport, existing);
    expect(merged.relationship.followsMe).toBe(true);
    expect(merged.relationship.followedByMe).toBe(true);
    expect(merged.relationship.mutual).toBe(true);
  });
});
