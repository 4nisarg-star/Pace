/**
 * Stress tests for the five open problems in the math handoff.
 *
 * Each function returns plain rows that the Methodology page renders and the
 * test suite asserts against, so the numbers shown in the app are always the
 * numbers the engine actually produces.
 *
 * Unless stated otherwise, "days" here are business days.
 */
import { DEFAULT_CONFIG } from './config';
import { applyUrgency, chooseLookback, tierFromAdjusted, urgencyFactor } from './scoring';
import { normalCdf, poissonCdf, poissonInterval } from './stats';
import type { ScoringConfig, Tier, UrgencyCurve } from './types';

/* ------------------------------------------------------------------------ */
/* Shared: probability that a cohort gets flagged                            */
/* ------------------------------------------------------------------------ */

/**
 * Exact probability that a cohort truly moving at `truePace` (fraction, 1 = on
 * pace) is flagged yellow or worse, when completions over the window are
 * Poisson with mean truePace × requiredRate × lookback.
 *
 * method 'original': ratio over the window, no evidence gate.
 * method 'refined':  the engine's rule: the point estimate must cross the
 *                    yellow line AND the top of the 80% band must sit below
 *                    100% (confidently behind).
 */
export function flagProbability(
  truePace: number,
  requiredRate: number,
  lookback: number,
  method: 'original' | 'refined',
  cfg: ScoringConfig = DEFAULT_CONFIG,
  urgency = 1,
): number {
  const lambda = truePace * requiredRate * lookback;
  const expected = requiredRate * lookback;
  const flagged = (k: number) => {
    const pace = (k / expected) * 100;
    const below = applyUrgency(pace, urgency) < cfg.thresholds.yellow;
    if (method === 'original') return below;
    const [, hi] = poissonInterval(k, cfg.ciZ);
    return below && (hi / expected) * 100 < 100;
  };
  // flagged(k) is monotone: true for k below some cut-off, false above.
  let cut = -1;
  const kMax = Math.ceil(lambda + 10 * Math.sqrt(lambda + 1) + 20);
  for (let k = 0; k <= kMax; k++) {
    if (flagged(k)) cut = k;
    else break;
  }
  return cut < 0 ? 0 : poissonCdf(cut, lambda);
}

/* ------------------------------------------------------------------------ */
/* Problem 1: small-cohort noise floor                                       */
/* ------------------------------------------------------------------------ */

export interface NoiseRow {
  size: number;
  deadlineBd: number;
  requiredRate: number;
  originalLookback: number;
  originalExpected: number;
  originalFalseAlarm: number;
  refinedLookback: number;
  refinedExpected: number;
  refinedFalseAlarm: number;
  refinedDetection: number;
  /** Points the score drops if one typical day is replaced by a zero day, at 75% pace. */
  zeroDaySwing: number;
  lowSignal: boolean;
}

export function noiseFloorTable(cfg: ScoringConfig = DEFAULT_CONFIG): NoiseRow[] {
  const rows: NoiseRow[] = [];
  for (const deadlineBd of [30, 180]) {
    for (const size of [5, 10, 15, 20, 50, 100, 500]) {
      const remaining = size * 0.8;
      const r = remaining / deadlineBd;
      const L = chooseLookback(r, 10_000, cfg);
      rows.push({
        size,
        deadlineBd,
        requiredRate: r,
        originalLookback: 7,
        originalExpected: r * 7,
        originalFalseAlarm: flagProbability(1, r, 7, 'original', cfg),
        refinedLookback: L,
        refinedExpected: r * L,
        refinedFalseAlarm: flagProbability(1, r, L, 'refined', cfg),
        refinedDetection: flagProbability(0.5, r, L, 'refined', cfg),
        zeroDaySwing: 75 / L,
        lowSignal: r * L < cfg.minEvents,
      });
    }
  }
  return rows;
}

/* ------------------------------------------------------------------------ */
/* Problem 2: lookback window                                                */
/* ------------------------------------------------------------------------ */

export interface LookbackRow {
  daysLeft: number;
  originalLookback: number;
  refinedSmall: number;
  refinedLarge: number;
  originalFalseAlarmSmall: number;
  refinedFalseAlarmSmall: number;
  originalFalseAlarmLarge: number;
  refinedFalseAlarmLarge: number;
}

/** Small cohort: 40 clients remaining. Large cohort: 2,000 remaining. */
export function lookbackTable(cfg: ScoringConfig = DEFAULT_CONFIG): LookbackRow[] {
  return [3, 5, 7, 14, 30, 60, 180].map((d) => {
    const orig = Math.max(1, Math.min(7, Math.floor(d / 2)));
    const rs = 40 / d;
    const rl = 2000 / d;
    const ls = chooseLookback(rs, 10_000, cfg);
    const ll = chooseLookback(rl, 10_000, cfg);
    return {
      daysLeft: d,
      originalLookback: orig,
      refinedSmall: ls,
      refinedLarge: ll,
      originalFalseAlarmSmall: flagProbability(1, rs, orig, 'original', cfg),
      refinedFalseAlarmSmall: flagProbability(1, rs, ls, 'refined', cfg),
      originalFalseAlarmLarge: flagProbability(1, rl, orig, 'original', cfg),
      refinedFalseAlarmLarge: flagProbability(1, rl, ll, 'refined', cfg),
    };
  });
}

/* ------------------------------------------------------------------------ */
/* Problem 3: urgency curve                                                  */
/* ------------------------------------------------------------------------ */

export interface UrgencyRow {
  day: number;
  elapsed: number;
  /** The handoff's original formula: score × (1 + elapsed). */
  original: number;
  linear: number;
  quadratic: number;
  step: number;
  tiers: Record<'original' | UrgencyCurve, Tier>;
}

export const URGENCY_DAYS = [10, 30, 60, 90, 120, 150, 160, 170, 175, 179];

export function urgencyTable(rawPace = 75, totalDays = 180, cfg: ScoringConfig = DEFAULT_CONFIG): UrgencyRow[] {
  return URGENCY_DAYS.map((day) => {
    const f = day / totalDays;
    const original = rawPace * (1 + f);
    const linear = applyUrgency(rawPace, urgencyFactor(f, 'linear'));
    const quadratic = applyUrgency(rawPace, urgencyFactor(f, 'quadratic'));
    const step = applyUrgency(rawPace, urgencyFactor(f, 'step'));
    return {
      day,
      elapsed: f,
      original,
      linear,
      quadratic,
      step,
      tiers: {
        original: original >= 100 ? 'ok' : tierFromAdjusted(original, cfg),
        linear: tierFromAdjusted(linear, cfg),
        quadratic: tierFromAdjusted(quadratic, cfg),
        step: tierFromAdjusted(step, cfg),
      },
    };
  });
}

/* ------------------------------------------------------------------------ */
/* Problem 4: flag-rate calibration                                          */
/* ------------------------------------------------------------------------ */

/**
 * Expected share of cohorts with an adjusted score below `threshold`, when raw
 * pace ~ Normal(mean, sd) and cohorts are spread evenly across their timelines.
 *
 * adjusted < T  ⇔  pace < 100 − (100 − T) / u(f), integrated over f ∈ [0, 1].
 */
export function expectedFlagRate(
  threshold: number,
  mean = 90,
  sd = 15,
  curve: UrgencyCurve | 'none' = 'quadratic',
): number {
  if (curve === 'none') return normalCdf(threshold, mean, sd);
  const n = 400;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const u = urgencyFactor((i + 0.5) / n, curve);
    s += normalCdf(100 - (100 - threshold) / u, mean, sd);
  }
  return s / n;
}

export interface CalibrationRow {
  label: string;
  yellow: number;
  orange: number;
  red: number;
  urgency: UrgencyCurve | 'none';
  flagged: number;
  orangeOrRed: number;
  redOnly: number;
  claimed?: number;
}

export function calibrationTable(mean = 90, sd = 15): CalibrationRow[] {
  const row = (label: string, y: number, o: number, r: number, urgency: UrgencyCurve | 'none', claimed?: number): CalibrationRow => ({
    label,
    yellow: y,
    orange: o,
    red: r,
    urgency,
    flagged: expectedFlagRate(y, mean, sd, urgency),
    orangeOrRed: expectedFlagRate(o, mean, sd, urgency),
    redOnly: expectedFlagRate(r, mean, sd, urgency),
    claimed,
  });
  return [
    row('Handoff §3.6 (raw score)', 100, 80, 60, 'none', 0.42),
    row('Stress-test file (raw score)', 85, 65, 50, 'none', 0.19),
    row('Refined (raw score, no urgency)', 75, 50, 35, 'none'),
    row('Refined (adjusted score)', 75, 50, 35, 'quadratic'),
  ];
}

/** Threshold that flags exactly `target` of cohorts on the adjusted score (bisection). */
export function solveThreshold(target: number, mean = 90, sd = 15, curve: UrgencyCurve | 'none' = 'quadratic'): number {
  let lo = 0;
  let hi = 100;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (expectedFlagRate(mid, mean, sd, curve) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ------------------------------------------------------------------------ */
/* Problem 5: milestone effort weighting                                     */
/* ------------------------------------------------------------------------ */

export interface MilestoneRow {
  name: string;
  durationBd: number;
  downstreamBd: number;
  /** Original: weight = duration / mean duration; required × weight. */
  originalWeight: number;
  originalRequired: number;
  originalPace: number;
  /** Refined: required = remaining / (days left − downstream path). */
  effectiveWindow: number;
  refinedRequired: number;
  refinedPace: number;
  infeasible: boolean;
}

export const HANDOFF_MILESTONES = [
  { name: 'Intake / email response', durationBd: 3 },
  { name: 'Identity verification', durationBd: 5 },
  { name: 'Medical records received', durationBd: 45 },
  { name: 'Records review', durationBd: 7 },
  { name: 'Evidence scoring', durationBd: 2 },
  { name: 'Client sign-off', durationBd: 4 },
];

export function milestoneTable(remaining = 1000, daysLeft = 60, actualRate = 15): MilestoneRow[] {
  const ms = HANDOFF_MILESTONES;
  const meanDur = ms.reduce((a, m) => a + m.durationBd, 0) / ms.length;
  return ms.map((m, i) => {
    const downstreamBd = ms.slice(i + 1).reduce((a, x) => a + x.durationBd, 0);
    const base = remaining / daysLeft;
    const w = m.durationBd / meanDur;
    const effectiveWindow = daysLeft - downstreamBd;
    const infeasible = effectiveWindow <= 0;
    const refinedRequired = infeasible ? Infinity : remaining / effectiveWindow;
    return {
      name: m.name,
      durationBd: m.durationBd,
      downstreamBd,
      originalWeight: w,
      originalRequired: base * w,
      originalPace: (actualRate / (base * w)) * 100,
      effectiveWindow,
      refinedRequired,
      refinedPace: infeasible ? 0 : (actualRate / refinedRequired) * 100,
      infeasible,
    };
  });
}
