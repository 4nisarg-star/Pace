/**
 * Lazily computed score histories (for sparklines and trend charts).
 * Scoring 60 cohorts × 30 days synchronously would block the first paint, so
 * work is queued and done in small slices between frames.
 */
import { useEffect, useState } from 'react';
import { scoreCohort } from '../engine/scoring';
import type { CohortData, ScoringConfig, StageOverrides } from '../engine/types';

export interface HistoryPoint {
  bd: number;
  adjusted: number;
  pace: number;
  paceLow: number;
  paceHigh: number;
  tier: string;
  status: string;
  open: number;
  atRisk: number;
}

const cache = new Map<string, HistoryPoint[]>();
const listeners = new Map<string, Set<() => void>>();
const queue: Array<{ key: string; run: () => HistoryPoint[] }> = [];
let scheduled = false;

function pump() {
  scheduled = false;
  const start = performance.now();
  while (queue.length && performance.now() - start < 12) {
    const job = queue.shift()!;
    if (cache.has(job.key)) continue;
    cache.set(job.key, job.run());
    listeners.get(job.key)?.forEach((fn) => fn());
  }
  if (queue.length) schedule();
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback;
  if (ric) ric(pump);
  else setTimeout(pump, 16);
}

export function historyKey(c: CohortData, toBd: number, days: number, step: number, cfg: ScoringConfig, ov: StageOverrides) {
  return `${c.id}|${toBd}|${days}|${step}|${cfg.urgencyCurve}|${JSON.stringify(ov)}`;
}

export function computeHistory(c: CohortData, toBd: number, days: number, step: number, cfg: ScoringConfig, ov: StageOverrides): HistoryPoint[] {
  const out: HistoryPoint[] = [];
  const from = Math.max(c.openBd + 2, toBd - days);
  for (let d = toBd; d >= from; d -= step) {
    const s = scoreCohort(c, d, cfg, ov);
    const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
    out.push({
      bd: d,
      adjusted: s.adjusted,
      pace: s.pace,
      paceLow: b?.paceLow ?? NaN,
      paceHigh: b?.paceHigh ?? NaN,
      tier: s.tier,
      status: s.status,
      open: s.open,
      atRisk: s.atRisk,
    });
  }
  return out.reverse();
}

export function useHistory(
  c: CohortData | undefined,
  toBd: number,
  days: number,
  step: number,
  cfg: ScoringConfig,
  ov: StageOverrides = {},
  priority = false,
): HistoryPoint[] | null {
  const key = c ? historyKey(c, toBd, days, step, cfg, ov) : '';
  const [, force] = useState(0);
  useEffect(() => {
    if (!c || cache.has(key)) return;
    const fn = () => force((x) => x + 1);
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key)!.add(fn);
    const job = { key, run: () => computeHistory(c, toBd, days, step, cfg, ov) };
    if (priority) queue.unshift(job);
    else queue.push(job);
    schedule();
    return () => {
      listeners.get(key)?.delete(fn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return c ? cache.get(key) ?? null : null;
}
