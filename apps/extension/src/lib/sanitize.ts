const PATTERNS: ReadonlyArray<RegExp> = [
  /Bearer\s+[A-Za-z0-9_+./-]{16,}/g,
  /\bAA[A-Za-z0-9_-]{30,}\b/g,
  /\b[A-Za-z0-9_-]{40,}\b/g,
];

/**
 * Replace token-shaped substrings with [redacted] before serializing into
 * audit logs, ImportRun.errorMessage fields, or any other persisted surface.
 *
 * Goal: be defensive against echoed tokens from upstream errors. UI display
 * code can still show the raw message to the user.
 */
export function scrubSecrets(input: string): string {
  let out = input;
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, '[redacted]');
  }
  return out;
}
