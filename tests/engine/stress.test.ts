/**
 * These tests pin the findings reported on the Methodology page, so the page
 * can never drift from what the engine actually does.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/engine/config';
import {
  calibrationTable,
  expectedFlagRate,
  flagProbability,
  lookbackTable,
  milestoneTable,
  noiseFloorTable,
  solveThreshold,
  urgencyTable,
} from '../../src/engine/stress';

describe('Problem 1: noise floor', () => {
  const rows = noiseFloorTable();

  it('the original 7-day ratio false-alarms often on small cohorts', () => {
    const small = rows.filter((r) => r.size <= 20);
    for (const r of small) expect(r.originalFalseAlarm).toBeGreaterThan(0.25);
  });

  it('the refined rule keeps false alarms on on-pace cohorts at or under 10%', () => {
    for (const r of rows) expect(r.refinedFalseAlarm).toBeLessThanOrEqual(0.1);
  });

  it('the refined rule still catches most half-pace cohorts once volume allows', () => {
    for (const r of rows.filter((x) => !x.lowSignal && x.refinedExpected >= 10)) expect(r.refinedDetection).toBeGreaterThan(0.7);
  });

  it('a single zero day moves the score by at most 15 points', () => {
    for (const r of rows) expect(r.zeroDaySwing).toBeLessThanOrEqual(15 + 1e-9);
  });

  it('cohorts too sparse to measure are marked low-signal instead of scored', () => {
    const r = rows.find((x) => x.size === 10 && x.deadlineBd === 180)!;
    expect(r.lowSignal).toBe(true);
    expect(r.refinedFalseAlarm).toBe(0);
  });
});

describe('Problem 2: lookback', () => {
  const rows = lookbackTable();
  it('the original window collapses to 1 day with 3 days left', () => {
    expect(rows[0].originalLookback).toBe(1);
  });
  it('the refined window never drops below the floor', () => {
    for (const r of rows) {
      expect(r.refinedSmall).toBeGreaterThanOrEqual(DEFAULT_CONFIG.minLookbackBd);
      expect(r.refinedLarge).toBeGreaterThanOrEqual(DEFAULT_CONFIG.minLookbackBd);
    }
  });
  it('the refined window has fewer false alarms on the small cohort at every horizon', () => {
    for (const r of rows) expect(r.refinedFalseAlarmSmall).toBeLessThanOrEqual(r.originalFalseAlarmSmall + 1e-9);
  });
});

describe('Problem 3: urgency', () => {
  const rows = urgencyTable(75);
  it('the original formula pushes a behind cohort above 100% near the deadline', () => {
    expect(rows[rows.length - 1].original).toBeGreaterThan(140);
    expect(rows[rows.length - 1].tiers.original).toBe('ok');
  });
  it('the quadratic curve is quiet early and escalates late', () => {
    const at = (d: number) => rows.find((r) => r.day === d)!;
    expect(at(10).tiers.quadratic).toBe('ok');
    expect(at(60).tiers.quadratic).toBe('ok');
    expect(at(120).tiers.quadratic).toBe('yellow');
    expect(at(170).tiers.quadratic).toBe('orange');
    expect(at(179).quadratic).toBeLessThan(at(90).quadratic);
  });
  it('the quadratic curve has no jumps (unlike the step function)', () => {
    let maxJumpQ = 0;
    let maxJumpS = 0;
    for (let i = 1; i < rows.length; i++) {
      maxJumpQ = Math.max(maxJumpQ, (rows[i - 1].quadratic - rows[i].quadratic) / (rows[i].day - rows[i - 1].day));
      maxJumpS = Math.max(maxJumpS, (rows[i - 1].step - rows[i].step) / (rows[i].day - rows[i - 1].day));
    }
    expect(maxJumpQ).toBeLessThan(maxJumpS);
  });
});

describe('Problem 4: calibration', () => {
  const rows = calibrationTable();
  it('the handoff thresholds flag about 75% of cohorts, not 42%', () => {
    expect(rows[0].flagged).toBeCloseTo(0.748, 2);
  });
  it('the stress-test thresholds flag about 37%, not 19%', () => {
    expect(rows[1].flagged).toBeCloseTo(0.369, 2);
  });
  it('the refined thresholds land in the 15–25% target on the adjusted score', () => {
    const refined = rows[3];
    expect(refined.flagged).toBeGreaterThan(0.15);
    expect(refined.flagged).toBeLessThan(0.25);
    expect(refined.orangeOrRed).toBeLessThan(0.08);
  });
  it('solveThreshold inverts expectedFlagRate', () => {
    const th = solveThreshold(0.2);
    expect(expectedFlagRate(th)).toBeCloseTo(0.2, 4);
    expect(th).toBeGreaterThan(70);
    expect(th).toBeLessThan(80);
  });
  it('without urgency, a 20% target needs the 20th percentile of N(90,15)', () => {
    expect(solveThreshold(0.2, 90, 15, 'none')).toBeCloseTo(77.38, 1);
  });
});

describe('Problem 5: milestone weighting', () => {
  const rows = milestoneTable();
  it('the original weight calls a late-stage cohort far ahead and ignores the path', () => {
    const scoring = rows.find((r) => r.name === 'Evidence scoring')!;
    expect(scoring.originalPace).toBeGreaterThan(400);
  });
  it('the refined window reveals that a cohort still at intake cannot finish', () => {
    expect(rows[0].infeasible).toBe(true);
    expect(rows[0].refinedPace).toBe(0);
  });
  it('the refined pace rises monotonically as the cohort moves down the pipeline', () => {
    for (let i = 1; i < rows.length; i++) expect(rows[i].refinedPace).toBeGreaterThanOrEqual(rows[i - 1].refinedPace);
  });
});

describe('flagProbability', () => {
  it('is a probability and falls as true pace rises', () => {
    const a = flagProbability(0.5, 5, 5, 'refined');
    const b = flagProbability(1.0, 5, 5, 'refined');
    const c = flagProbability(1.5, 5, 5, 'refined');
    for (const p of [a, b, c]) expect(p >= 0 && p <= 1).toBe(true);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThanOrEqual(c);
  });
});
