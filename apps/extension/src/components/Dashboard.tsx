import type { ReactElement } from 'react';

import type { AccountStats } from '../lib/account-stats.js';

interface DashboardProps {
  stats: AccountStats;
}

export function Dashboard({ stats }: DashboardProps): ReactElement {
  return (
    <section className="dashboard">
      <div className="dashboard-row">
        <div className="dashboard-card dashboard-gauge-card">
          <QualityGauge stats={stats} />
        </div>
        <div className="dashboard-card dashboard-pie-card">
          <DistributionPie stats={stats} />
        </div>
        <div className="dashboard-card dashboard-counts-card">
          <CountStack stats={stats} />
        </div>
      </div>

      <div className="dashboard-row dashboard-stats-row">
        <StatCell label="Total imported" value={stats.total} />
        <StatCell label="Followers" value={stats.followers} />
        <StatCell label="Following" value={stats.following} />
        <StatCell label="Mutuals" value={stats.mutuals} />
        <StatCell label="Verified" value={stats.verified} />
      </div>

      <div className="dashboard-row">
        <div className="dashboard-card dashboard-bars-card">
          <CharacteristicsBars stats={stats} />
        </div>
      </div>
    </section>
  );
}

const TIER_STYLES: Record<AccountStats['qualityTier'], { color: string; tagline: string }> = {
  Outstanding: {
    color: 'var(--gauge-outstanding)',
    tagline: 'Healthy account, high signal-to-noise.',
  },
  Solid: {
    color: 'var(--gauge-solid)',
    tagline: 'Mostly real, with a few clusters worth reviewing.',
  },
  Modest: {
    color: 'var(--gauge-modest)',
    tagline: 'Significant noise — review the bot and inactive lists.',
  },
};

function QualityGauge({ stats }: { stats: AccountStats }): ReactElement {
  const cx = 150;
  const cy = 140;
  const r = 100;
  const score = Math.max(0, Math.min(100, stats.qualityScore));
  const angle = Math.PI * (1 - score / 100);
  const needleX = cx + (r - 10) * Math.cos(angle);
  const needleY = cy - (r - 10) * Math.sin(angle);

  const tier = TIER_STYLES[stats.qualityTier];

  return (
    <div className="quality-gauge">
      <header className="quality-gauge-header">
        <h3>
          <span style={{ color: tier.color }}>{stats.qualityTier}</span> Account Quality
        </h3>
        <p>{tier.tagline}</p>
      </header>

      <svg viewBox="0 0 300 200" className="quality-gauge-svg" aria-label={`Quality score ${score} of 100`}>
        <path
          d={arcPath(cx, cy, r, 0, 40)}
          stroke="var(--gauge-modest)"
          strokeWidth="22"
          fill="none"
          strokeLinecap="butt"
        />
        <path
          d={arcPath(cx, cy, r, 40, 70)}
          stroke="var(--gauge-solid)"
          strokeWidth="22"
          fill="none"
          strokeLinecap="butt"
        />
        <path
          d={arcPath(cx, cy, r, 70, 100)}
          stroke="var(--gauge-outstanding)"
          strokeWidth="22"
          fill="none"
          strokeLinecap="butt"
        />

        <text {...arcLabel(cx, cy, r + 18, 0)} className="quality-gauge-tick">0</text>
        <text {...arcLabel(cx, cy, r + 18, 20)} className="quality-gauge-tick">20</text>
        <text {...arcLabel(cx, cy, r + 18, 40)} className="quality-gauge-tick">40</text>
        <text {...arcLabel(cx, cy, r + 18, 60)} className="quality-gauge-tick">60</text>
        <text {...arcLabel(cx, cy, r + 18, 80)} className="quality-gauge-tick">80</text>
        <text {...arcLabel(cx, cy, r + 18, 100)} className="quality-gauge-tick">100</text>

        <text {...arcLabel(cx, cy, r - 22, 20)} className="quality-gauge-band">MODEST</text>
        <text {...arcLabel(cx, cy, r - 22, 55)} className="quality-gauge-band">SOLID</text>
        <text {...arcLabel(cx, cy, r - 22, 85)} className="quality-gauge-band">OUTSTANDING</text>

        <line
          x1={cx}
          y1={cy}
          x2={needleX}
          y2={needleY}
          stroke="#444"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r={36} fill={tier.color} stroke="white" strokeWidth="3" />
        <text
          x={cx}
          y={cy + 11}
          textAnchor="middle"
          fontSize="32"
          fontWeight="700"
          fill="#1f1f1f"
        >
          {score}
        </text>
      </svg>

      <p className="quality-gauge-footer">
        <strong>Account Quality Score</strong> · derived from the local rules engine
      </p>
    </div>
  );
}

function arcPath(cx: number, cy: number, r: number, fromScore: number, toScore: number): string {
  const a1 = Math.PI * (1 - fromScore / 100);
  const a2 = Math.PI * (1 - toScore / 100);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy - r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2);
  const y2 = cy - r * Math.sin(a2);
  return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`;
}

function arcLabel(
  cx: number,
  cy: number,
  r: number,
  score: number,
): { x: number; y: number; textAnchor: 'middle' | 'start' | 'end' } {
  const a = Math.PI * (1 - score / 100);
  return {
    x: cx + r * Math.cos(a),
    y: cy - r * Math.sin(a),
    textAnchor: 'middle',
  };
}

function DistributionPie({ stats }: { stats: AccountStats }): ReactElement {
  const cx = 110;
  const cy = 110;
  const r = 90;
  const segments: Array<{ label: string; value: number; color: string }> = [
    { label: 'Likely real', value: stats.likelyReal, color: 'var(--label-likely-real-bg)' },
    { label: 'Review', value: stats.review, color: 'var(--label-review-bg)' },
    { label: 'Likely bot', value: stats.likelyBot, color: 'var(--label-likely-bot-bg)' },
  ];
  const total = segments.reduce((s, x) => s + x.value, 0);

  if (total === 0) {
    return (
      <div className="distribution-pie">
        <h3>Distribution</h3>
        <p className="distribution-empty">No imported accounts yet.</p>
      </div>
    );
  }

  let acc = 0;
  const arcs = segments.map((seg) => {
    const start = (acc / total) * 2 * Math.PI;
    acc += seg.value;
    const end = (acc / total) * 2 * Math.PI;
    return { ...seg, start, end };
  });

  return (
    <div className="distribution-pie">
      <h3>Distribution</h3>
      <div className="distribution-pie-content">
        <svg viewBox="0 0 220 220" className="distribution-pie-svg">
          {arcs.map((seg) => {
            const x1 = cx + r * Math.sin(seg.start);
            const y1 = cy - r * Math.cos(seg.start);
            const x2 = cx + r * Math.sin(seg.end);
            const y2 = cy - r * Math.cos(seg.end);
            const largeArc = seg.end - seg.start > Math.PI ? 1 : 0;
            const d =
              seg.value === total
                ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.001} ${cy - r} Z`
                : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
            return (
              <path
                key={seg.label}
                d={d}
                fill={seg.color}
                stroke="white"
                strokeWidth="2"
              />
            );
          })}
          <circle cx={cx} cy={cy} r={48} fill="var(--color-surface)" />
          <text
            x={cx}
            y={cy - 4}
            textAnchor="middle"
            fontSize="22"
            fontWeight="700"
            fill="#1f1f1f"
          >
            {total.toLocaleString()}
          </text>
          <text
            x={cx}
            y={cy + 16}
            textAnchor="middle"
            fontSize="11"
            fill="var(--color-muted)"
          >
            accounts
          </text>
        </svg>
        <ul className="distribution-pie-legend">
          {segments.map((seg) => {
            const pct = total === 0 ? 0 : (seg.value / total) * 100;
            return (
              <li key={seg.label}>
                <span className="legend-dot" style={{ background: seg.color }} />
                <span className="legend-label">{seg.label}</span>
                <span className="legend-value">
                  {seg.value.toLocaleString()} · {pct.toFixed(1)}%
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function CountStack({ stats }: { stats: AccountStats }): ReactElement {
  return (
    <div className="count-stack">
      <CountCard
        primary={stats.likelyBot}
        label="Likely bots"
        sub="Flagged by the scoring engine"
        kind="bot"
      />
      <CountCard
        primary={stats.review}
        label="To review"
        sub="Mid-confidence accounts"
        kind="review"
      />
      <CountCard
        primary={stats.likelyReal}
        label="Likely real"
        sub="Low-risk accounts"
        kind="real"
      />
      <CountCard
        primary={stats.mutuals}
        label="Mutuals"
        sub="You follow each other"
        kind="info"
      />
    </div>
  );
}

function CountCard({
  primary,
  label,
  sub,
  kind,
}: {
  primary: number;
  label: string;
  sub: string;
  kind: 'bot' | 'review' | 'real' | 'info';
}): ReactElement {
  return (
    <div className={`count-card count-card-${kind}`}>
      <div className="count-card-primary">{primary.toLocaleString()}</div>
      <div className="count-card-label">{label}</div>
      <div className="count-card-sub">{sub}</div>
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: number }): ReactElement {
  return (
    <div className="stat-cell">
      <div className="stat-cell-label">{label}</div>
      <div className="stat-cell-value">{value.toLocaleString()}</div>
    </div>
  );
}

function CharacteristicsBars({ stats }: { stats: AccountStats }): ReactElement {
  const total = Math.max(stats.total, 1);
  const items: Array<{ label: string; value: number; color: string }> = [
    { label: 'Empty / short bio', value: stats.emptyOrShortBio, color: 'var(--label-review-bg)' },
    { label: 'No posts', value: stats.noPosts, color: 'var(--label-likely-bot-bg)' },
    {
      label: 'Default avatar',
      value: stats.defaultAvatar,
      color: 'var(--gauge-modest)',
    },
    {
      label: 'Suspicious username',
      value: stats.suspiciousUsername,
      color: 'var(--label-likely-bot-bg)',
    },
    { label: 'New account (<30d)', value: stats.newAccount, color: 'var(--label-review-bg)' },
    {
      label: 'Verified',
      value: stats.verified,
      color: 'var(--label-likely-real-bg)',
    },
  ];

  return (
    <div className="characteristics-bars">
      <h3>Following Characteristics</h3>
      <p className="characteristics-help">
        How often each rule fired across the imported set.
      </p>
      <ul>
        {items.map((it) => {
          const pct = (it.value / total) * 100;
          return (
            <li key={it.label}>
              <div className="bar-header">
                <span className="bar-label">{it.label}</span>
                <span className="bar-value">
                  {it.value.toLocaleString()}{' '}
                  <span className="bar-pct">{pct.toFixed(1)}%</span>
                </span>
              </div>
              <div className="bar-track">
                <div
                  className="bar-fill"
                  style={{ width: `${Math.min(pct, 100)}%`, background: it.color }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
