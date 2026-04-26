import { describe, expect, it } from 'vitest';

import { scrubSecrets } from './sanitize.js';

describe('scrubSecrets', () => {
  it('redacts Bearer-prefixed tokens', () => {
    const input = 'auth failed: Bearer AAAA1234567890abcdefXYZ';
    expect(scrubSecrets(input)).toContain('[redacted]');
    expect(scrubSecrets(input)).not.toContain('AAAA1234567890abcdefXYZ');
  });

  it('redacts long token-shaped substrings', () => {
    const token = 'very-long-token-AAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const input = `failed for token=${token}`;
    expect(scrubSecrets(input)).toContain('[redacted]');
    expect(scrubSecrets(input)).not.toContain(token);
  });

  it('leaves normal messages alone', () => {
    expect(scrubSecrets('Bad Request')).toBe('Bad Request');
    expect(scrubSecrets('rate limited, retry in 30s')).toBe('rate limited, retry in 30s');
  });

  it('redacts the X v2 AAAA-style tokens specifically', () => {
    const t = 'AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPPQQRRSS';
    const input = `error contained ${t} which is a token`;
    expect(scrubSecrets(input)).not.toContain(t);
  });
});
