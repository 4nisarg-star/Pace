import type { ReactNode } from 'react';
import type { CohortScore, Status } from '../engine/types';
import { STATUS_META, fmtScore } from './format';
import { Icon, type IconName } from './Icon';

export function StatusBadge({ status, size = 'md' }: { status: Status; size?: 'sm' | 'md' }) {
  const m = STATUS_META[status];
  return (
    <span className={`badge badge-${m.cls} badge-${size}`}>
      <Icon name={m.icon} size={size === 'sm' ? 12 : 14} />
      {m.label}
    </span>
  );
}

export function DataBadges({ s, compact = false }: { s: CohortScore; compact?: boolean }) {
  const items: Array<{ key: string; label: string; title: string }> = [];
  if (s.data.stall) items.push({ key: 'stall', label: compact ? 'Sync' : 'Sync stalled', title: `No completions recorded for ${s.data.stallDays} business days` });
  if (s.data.spike) items.push({ key: 'spike', label: compact ? 'Spike' : 'Volume spike', title: `${s.data.spikeCount} completions in one day` });
  if (s.finalStretch) items.push({ key: 'final', label: compact ? 'Final' : 'Final stretch', title: `${s.bdRemaining} business days left` });
  if (!items.length) return null;
  return (
    <span className="data-badges">
      {items.map((i) => (
        <span key={i.key} className={`chip chip-${i.key}`} title={i.title}>
          <Icon name={i.key === 'final' ? 'clock' : 'database'} size={12} />
          {i.label}
        </span>
      ))}
    </span>
  );
}

export function Tile({
  label,
  value,
  sub,
  tone,
  icon,
  children,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'red' | 'orange' | 'yellow' | 'ok' | 'gray' | 'good' | 'bad';
  icon?: IconName;
  children?: ReactNode;
}) {
  return (
    <div className={`tile ${tone ? `tone-${tone}` : ''}`}>
      <div className="tile-label">
        {icon && <Icon name={icon} size={14} />}
        {label}
      </div>
      <div className="tile-value">{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
      {children}
    </div>
  );
}

export function Section({ title, aside, children, id }: { title: ReactNode; aside?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="section" id={id}>
      <header className="section-head">
        <h2>{title}</h2>
        {aside && <div className="section-aside">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; count?: number }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
          type="button"
        >
          {o.label}
          {o.count !== undefined && <span className="seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Adjusted score on a 0–150 track with the tier cut-offs marked. */
export function ScoreMeter({ value, thresholds }: { value: number; thresholds: { yellow: number; orange: number; red: number } }) {
  const max = 150;
  const pct = (x: number) => `${(Math.min(max, Math.max(0, x)) / max) * 100}%`;
  return (
    <div className="meter" aria-hidden>
      <div className="meter-zone z-red" style={{ left: 0, width: pct(thresholds.red) }} />
      <div className="meter-zone z-orange" style={{ left: pct(thresholds.red), width: `calc(${pct(thresholds.orange)} - ${pct(thresholds.red)})` }} />
      <div className="meter-zone z-yellow" style={{ left: pct(thresholds.orange), width: `calc(${pct(thresholds.yellow)} - ${pct(thresholds.orange)})` }} />
      <div className="meter-tick" style={{ left: pct(100) }} />
      {Number.isFinite(value) && <div className="meter-dot" style={{ left: pct(value) }} />}
    </div>
  );
}

/** Point estimate with its 80% band, on a 0–200% axis with 100% marked. */
export function PaceBand({ pace, low, high, muted }: { pace: number; low: number; high: number; muted?: boolean }) {
  if (!Number.isFinite(pace)) return <span className="muted">—</span>;
  const max = 200;
  const x = (v: number) => (Math.min(max, Math.max(0, v)) / max) * 100;
  return (
    <div className={`paceband ${muted ? 'muted' : ''}`} title={`${fmtScore(pace)}% (80% band ${fmtScore(low)}–${fmtScore(high)}%)`}>
      <div className="pb-track">
        <div className="pb-100" style={{ left: `${x(100)}%` }} />
        {Number.isFinite(low) && Number.isFinite(high) && (
          <div className="pb-range" style={{ left: `${x(low)}%`, width: `${Math.max(0.5, x(high) - x(low))}%` }} />
        )}
        <div className="pb-dot" style={{ left: `${x(pace)}%` }} />
      </div>
      <span className="pb-val">{fmtScore(pace)}%</span>
    </div>
  );
}

export function Sparkline({ values, yellow, width = 96, height = 28 }: { values: number[] | null; yellow: number; width?: number; height?: number }) {
  if (!values) return <div className="spark-skel" style={{ width, height }} />;
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return <div className="spark-empty" style={{ width, height }} />;
  const max = 150;
  const pad = 3;
  const xs = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const ys = (v: number) => pad + (1 - Math.min(max, Math.max(0, v)) / max) * (height - pad * 2);
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`;
    pen = true;
  });
  const lastIdx = values.length - 1 - [...values].reverse().findIndex(Number.isFinite);
  return (
    <svg width={width} height={height} className="spark" aria-hidden>
      <line x1={pad} x2={width - pad} y1={ys(yellow)} y2={ys(yellow)} className="spark-ref" />
      <path d={d} className="spark-line" />
      <circle cx={xs(lastIdx)} cy={ys(values[lastIdx])} r={2.5} className="spark-dot" />
    </svg>
  );
}

export function Empty({ icon = 'check', title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={22} />
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}
