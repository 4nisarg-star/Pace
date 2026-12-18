/**
 * Hand-built SVG charts. One y-axis per chart, thin 2px lines, recessive grid,
 * a crosshair + tooltip on hover, and direct labels where there are few series.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => setW(Math.max(260, entries[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export interface Series {
  id: string;
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
  width?: number;
}

export interface Band {
  from: number;
  to: number;
  className: string;
  label?: string;
}

export function LineChart({
  x,
  series,
  yMax,
  yMin = 0,
  height = 240,
  bands = [],
  refLines = [],
  xLabel,
  yLabel,
  formatX = (v) => String(v),
  formatY = (v) => `${Math.round(v)}`,
  tooltipExtra,
  ariaLabel,
}: {
  x: number[];
  series: Series[];
  yMax: number;
  yMin?: number;
  height?: number;
  bands?: Band[];
  refLines?: Array<{ y: number; label: string }>;
  xLabel?: string;
  yLabel?: string;
  formatX?: (v: number) => string;
  formatY?: (v: number) => string;
  tooltipExtra?: (i: number) => ReactNode;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { l: 40, r: 16, t: 12, b: xLabel ? 36 : 24 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const x0 = x[0];
  const x1 = x[x.length - 1];
  const sx = (v: number) => m.l + ((v - x0) / (x1 - x0 || 1)) * iw;
  const sy = (v: number) => m.t + (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * ih;

  const yTicks: number[] = [];
  const step = niceStep((yMax - yMin) / 4);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) yTicks.push(v);
  const xTicks = pickTicks(x, Math.max(3, Math.floor(iw / 90)));

  const path = (vals: number[]) => {
    let d = '';
    let pen = false;
    vals.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${sx(x[i]).toFixed(1)},${sy(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.target as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const v = x0 + (px / rect.width) * (x1 - x0);
    let best = 0;
    for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - v) < Math.abs(x[best] - v)) best = i;
    setHover(best);
  };

  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {bands.map((b) => (
          <rect key={b.className} x={m.l} width={iw} y={sy(b.to)} height={Math.max(0, sy(b.from) - sy(b.to))} className={`band ${b.className}`} />
        ))}
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={sy(t)} y2={sy(t)} className="grid" />
            <text x={m.l - 8} y={sy(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {formatY(t)}
            </text>
          </g>
        ))}
        <line x1={m.l} x2={m.l + iw} y1={m.t + ih} y2={m.t + ih} className="axis" />
        {xTicks.map((i) => (
          <text key={i} x={sx(x[i])} y={m.t + ih + 16} className="tick" textAnchor="middle">
            {formatX(x[i])}
          </text>
        ))}
        {xLabel && (
          <text x={m.l + iw / 2} y={height - 4} className="axis-label" textAnchor="middle">
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text x={12} y={m.t + ih / 2} className="axis-label" textAnchor="middle" transform={`rotate(-90 12 ${m.t + ih / 2})`}>
            {yLabel}
          </text>
        )}
        {refLines.map((r) => (
          <g key={r.label}>
            <line x1={m.l} x2={m.l + iw} y1={sy(r.y)} y2={sy(r.y)} className="refline" />
            <text x={m.l + iw - 4} y={sy(r.y) - 5} className="ref-label" textAnchor="end">
              {r.label}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <path
            key={s.id}
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.width ?? 2}
            strokeDasharray={s.dashed ? '5 4' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {hover !== null && (
          <g>
            <line x1={sx(x[hover])} x2={sx(x[hover])} y1={m.t} y2={m.t + ih} className="crosshair" />
            {series.map((s) =>
              Number.isFinite(s.values[hover]) ? (
                <circle key={s.id} cx={sx(x[hover])} cy={sy(s.values[hover])} r={4} fill={s.color} className="hover-dot" />
              ) : null,
            )}
          </g>
        )}
        <rect
          x={m.l}
          y={m.t}
          width={iw}
          height={ih}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover !== null && (
        <div
          className="tooltip"
          style={{
            left: Math.min(width - 190, Math.max(0, sx(x[hover]) + 12)),
            top: m.t,
          }}
        >
          <div className="tt-title">{formatX(x[hover])}</div>
          {series.map((s) => (
            <div className="tt-row" key={s.id}>
              <span className="tt-key" style={{ background: s.color }} />
              <span className="tt-label">{s.label}</span>
              <span className="tt-val">{Number.isFinite(s.values[hover]) ? formatY(s.values[hover]) : '—'}</span>
            </div>
          ))}
          {tooltipExtra?.(hover)}
        </div>
      )}
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.id} className="legend-item">
              <svg width="18" height="8" aria-hidden>
                <line x1="1" x2="17" y1="4" y2="4" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '4 3' : undefined} />
              </svg>
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Histogram({
  bins,
  height = 200,
  ariaLabel,
  refLines = [],
  xLabel,
}: {
  bins: Array<{ from: number; to: number; count: number; className: string; label: string }>;
  height?: number;
  ariaLabel: string;
  refLines?: Array<{ x: number; label: string }>;
  xLabel?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const m = { l: 32, r: 12, t: 16, b: xLabel ? 38 : 24 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const lo = bins[0].from;
  const hi = bins[bins.length - 1].to;
  const sx = (v: number) => m.l + ((v - lo) / (hi - lo)) * iw;
  const maxC = Math.max(1, ...bins.map((b) => b.count));
  const sy = (c: number) => m.t + (1 - c / maxC) * ih;
  const yStep = niceStep(maxC / 3) || 1;
  const yTicks: number[] = [];
  for (let v = 0; v <= maxC; v += Math.max(1, yStep)) yTicks.push(v);
  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={height} role="img" aria-label={ariaLabel}>
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={sy(t)} y2={sy(t)} className="grid" />
            <text x={m.l - 6} y={sy(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {t}
            </text>
          </g>
        ))}
        {bins.map((b, i) => {
          const x = sx(b.from) + 1;
          const w = Math.max(1, sx(b.to) - sx(b.from) - 2);
          const y = sy(b.count);
          const h = m.t + ih - y;
          return (
            <g key={i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={sx(b.from)} y={m.t} width={sx(b.to) - sx(b.from)} height={ih} fill="transparent" />
              {b.count > 0 && <path d={roundedTop(x, y, w, h, Math.min(3, w / 2))} className={`bar ${b.className} ${hover === i ? 'hover' : ''}`} />}
            </g>
          );
        })}
        <line x1={m.l} x2={m.l + iw} y1={m.t + ih} y2={m.t + ih} className="axis" />
        {[lo, ...refLines.map((r) => r.x), hi].map((v) => (
          <text key={v} x={sx(v)} y={m.t + ih + 15} className="tick" textAnchor="middle">
            {v === hi ? `${bins[bins.length - 1].from}+` : v}
          </text>
        ))}
        {refLines.map((r) => (
          <line key={r.label} x1={sx(r.x)} x2={sx(r.x)} y1={m.t - 4} y2={m.t + ih} className="refline" />
        ))}
        {xLabel && (
          <text x={m.l + iw / 2} y={height - 4} className="axis-label" textAnchor="middle">
            {xLabel}
          </text>
        )}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(width - 170, sx(bins[hover].to) + 6), top: m.t }}>
          <div className="tt-title">
            Adjusted {bins[hover].from}–{bins[hover].to}
          </div>
          <div className="tt-row">
            <span className="tt-label">{bins[hover].label}</span>
            <span className="tt-val">{bins[hover].count} cohorts</span>
          </div>
        </div>
      )}
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= r) return `M${x},${y + h}V${y}H${x + w}V${y + h}Z`;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

function pickTicks(x: number[], n: number): number[] {
  if (x.length <= n) return x.map((_, i) => i);
  const out: number[] = [];
  for (let k = 0; k < n; k++) out.push(Math.round((k / (n - 1)) * (x.length - 1)));
  return [...new Set(out)];
}
