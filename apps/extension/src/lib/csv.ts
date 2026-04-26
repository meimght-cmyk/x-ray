import type { ScoredRow } from '../types.js';

const HEADER = [
  'id',
  'username',
  'profileUrl',
  'displayName',
  'bio',
  'followers',
  'following',
  'posts',
  'verified',
  'mutual',
  'score',
  'label',
  'confidence',
  'reasons',
  'decision',
] as const;

function escapeCsvField(field: unknown): string {
  if (field === null || field === undefined) return '';
  if (typeof field === 'boolean') return field ? 'true' : 'false';
  const s = String(field);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function rowsToCsv(rows: ScoredRow[]): string {
  const lines: string[] = [HEADER.join(',')];
  for (const row of rows) {
    const a = row.account;
    const reasons = row.score.reasons.map((r) => r.code).join('; ');
    const cells: unknown[] = [
      a.id,
      a.username,
      `https://x.com/${a.username}`,
      a.displayName ?? '',
      a.bio ?? '',
      a.followersCount,
      a.followingCount,
      a.postCount,
      a.verified,
      a.relationship.mutual,
      row.score.score,
      row.score.label,
      row.score.confidence,
      reasons,
      row.decision.decision,
    ];
    lines.push(cells.map(escapeCsvField).join(','));
  }
  return lines.join('\r\n');
}

export interface DownloadOptions {
  filename: string;
  /** Injected for testability. */
  createUrl?: (blob: Blob) => string;
  revokeUrl?: (url: string) => void;
  document?: Document;
}

export function downloadCsv(csv: string, options: DownloadOptions): void {
  const doc = options.document ?? document;
  const createUrl = options.createUrl ?? URL.createObjectURL.bind(URL);
  const revokeUrl = options.revokeUrl ?? URL.revokeObjectURL.bind(URL);

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = createUrl(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = options.filename;
  doc.body.appendChild(link);
  link.click();
  doc.body.removeChild(link);
  revokeUrl(url);
}
