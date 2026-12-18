import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/engine/config';
import { applyUrgency, chooseLookback, maxTier, scoreCohort, tierFromAdjusted, urgencyFactor } from '../../src/engine/scoring';
import { makeCohort, steadyCohort, STAGES } from '../helpers';

const T = 100;

describe('urgency', () => {
  it('runs from 0.5 at open to 2.5 at the deadline, neutral at the midpoint', () => {
    expect(urgencyFactor(0, 'quadratic')).toBeCloseTo(0.5);
    expect(urgencyFactor(0.5, 'quadratic')).toBeCloseTo(1.0);
    expect(urgencyFactor(1, 'quadratic')).toBeCloseTo(2.5);
    expect(urgencyFactor(1, 'linear')).toBeCloseTo(2.5);
    expect(urgencyFactor(0.95, 'step')).toBe(2.5);
  });

  it('is monotone non-decreasing for every curve', () => {
    for (const curve of ['linear', 'quadratic', 'step'] as const) {
      let prev = -Infinity;
      for (let f = 0; f <= 1.0001; f += 0.01) {
        const u = urgencyFactor(f, curve);
        expect(u).toBeGreaterThanOrEqual(prev);
        prev = u;
      }
    }
  });

  it('clamps elapsed fraction outside [0, 1]', () => {
    expect(urgencyFactor(-0.3, 'quadratic')).toBe(urgencyFactor(0, 'quadratic'));
    expect(urgencyFactor(1.7, 'quadratic')).toBe(urgencyFactor(1, 'quadratic'));
  });

  it('amplifies the shortfall, never the score', () => {
    // The original formula (score × urgency) made 75% look like 150% on deadline day.
    expect(applyUrgency(75, 2.5)).toBeCloseTo(37.5);
    expect(applyUrgency(75, 0.5)).toBeCloseTo(87.5);
    expect(applyUrgency(75, 1)).toBe(75);
  });

  it('leaves ahead-of-pace scores unchanged and floors at zero', () => {
    expect(applyUrgency(130, 2.5)).toBe(130);
    expect(applyUrgency(10, 2.5)).toBe(0);
  });

  it('a behind cohort only gets worse as the deadline approaches', () => {
    let prev = Infinity;
    for (let f = 0; f <= 1; f += 0.05) {
      const adj = applyUrgency(80, urgencyFactor(f, 'quadratic'));
      expect(adj).toBeLessThanOrEqual(prev);
      prev = adj;
    }
  });
});

describe('lookback', () => {
  const cfg = DEFAULT_CONFIG;
  it('targets enough events, within bounds', () => {
    expect(chooseLookback(100, 1000, cfg)).toBe(cfg.minLookbackBd);
    expect(chooseLookback(1, 1000, cfg)).toBe(15);
    expect(chooseLookback(0.01, 1000, cfg)).toBe(cfg.maxLookbackBd);
  });
  it('never reaches back before the cohort opened', () => {
    expect(chooseLookback(0.5, 3, cfg)).toBe(3);
    expect(chooseLookback(0.5, 0, cfg)).toBe(1);
  });
  it('does not collapse near the deadline', () => {
    // The original min(7, floor(days/2)) gave a 1-day window with 3 days left.
    expect(chooseLookback(40 / 3, 1000, cfg)).toBeGreaterThanOrEqual(cfg.minLookbackBd);
  });
});

describe('tiers', () => {
  it('maps adjusted scores to tiers at the calibrated cut-offs', () => {
    const { yellow, orange, red } = DEFAULT_CONFIG.thresholds;
    expect(tierFromAdjusted(yellow, DEFAULT_CONFIG)).toBe('ok');
    expect(tierFromAdjusted(yellow - 0.1, DEFAULT_CONFIG)).toBe('yellow');
    expect(tierFromAdjusted(orange - 0.1, DEFAULT_CONFIG)).toBe('orange');
    expect(tierFromAdjusted(red - 0.1, DEFAULT_CONFIG)).toBe('red');
    expect(tierFromAdjusted(NaN, DEFAULT_CONFIG)).toBe('ok');
  });
  it('maxTier picks the more severe', () => {
    expect(maxTier('yellow', 'red')).toBe('red');
    expect(maxTier('orange', 'ok')).toBe('orange');
  });
});

describe('scoreCohort', () => {
  it('scores an exactly-on-pace cohort at 100%', () => {
    // 10/day clearing stage B; 300 waiting; deadline leaves 30 days for B + 3 for C.
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.bottleneck).toBe(1);
    expect(s.stages[1].requiredRate).toBeCloseTo(10);
    expect(s.stages[1].actualRate).toBeCloseTo(10);
    expect(s.pace).toBeCloseTo(100);
    expect(s.adjusted).toBeCloseTo(100);
    expect(s.status).toBe('ok');
    expect(s.atRisk).toBe(0);
  });

  it('flags a half-pace cohort red late in its timeline', () => {
    const c = steadyCohort(10, 30, T, 600, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.pace).toBeCloseTo(50);
    // Opened day 0, deadline day 133, scored day 100: elapsed f = 100/133.
    const f = 100 / 133;
    const u = 0.5 + 2 * f * f;
    expect(s.urgency).toBeCloseTo(u, 6);
    expect(s.adjusted).toBeCloseTo(100 - 50 * u, 4);
    expect(s.tier).toBe('red');
    expect(s.reasons.some((r) => r.tier === 'red')).toBe(true);
  });

  it('is lenient toward the same shortfall early in a long timeline', () => {
    const c = steadyCohort(10, 30, T, 600, { deadlineBd: T + 33, originalDeadlineBd: T + 33, openBd: 0 });
    const late = scoreCohort(c, T);
    // Same shortfall, but the cohort opened only 20 days ago.
    const fresh = { ...c, openBd: T - 20 };
    const early = scoreCohort(fresh, T);
    expect(early.urgency).toBeLessThan(late.urgency);
    expect(early.adjusted).toBeGreaterThan(late.adjusted);
  });

  it('reports projected lateness consistent with the pace', () => {
    const c = steadyCohort(10, 30, T, 600, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    // 600 waiting at 10/day = 60 days + 3 downstream = 63 needed vs 33 left.
    expect(s.projection.bdNeeded).toBeCloseTo(63);
    expect(s.projection.slackBd).toBeCloseTo(-30);
    expect(s.projection.bestRate).toBeCloseTo(10);
  });

  it('never projects a finish earlier than the critical path allows', () => {
    // Waiting clients still need 4–8 days in B plus 3 in C, however fast the team works.
    const c = steadyCohort(50, 30, T, 20, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.projection.pathBoundBd).toBeCloseTo(11);
    expect(s.projection.bdNeeded).toBeGreaterThanOrEqual(11);
    expect(s.projection.bestFinishBd - T).toBeGreaterThanOrEqual(11);
  });

  it('marks a stage infeasible when the downstream path no longer fits', () => {
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 2, originalDeadlineBd: T + 2 });
    const s = scoreCohort(c, T);
    expect(s.stages[1].infeasible).toBe(true);
    expect(s.tier).toBe('red');
    expect(s.reasons[0].text).toMatch(/more than the 2 left/);
  });

  it('counts clients who cannot finish on the historical path', () => {
    // Waiting clients entered B 2–6 days ago: at least 4 days left in B + 3 for C = 7 > 6.
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 6, originalDeadlineBd: T + 6 });
    const s = scoreCohort(c, T);
    expect(s.atRisk).toBeGreaterThanOrEqual(300);
    expect(s.atRiskShare).toBeGreaterThan(DEFAULT_CONFIG.atRisk.red);
    expect(s.tier).toBe('red');
  });

  it('treats long-idle clients as stale and keeps them out of the pace ratio', () => {
    const base = steadyCohort(10, 30, T, 300, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const ghosts = Array.from({ length: 200 }, () => ({ arrival: T - 60, done: [] as number[] }));
    const plans = [] as Array<{ arrival: number; done: Array<number | null> }>;
    for (let i = 0; i < base.arrival.length; i++) {
      plans.push({ arrival: base.arrival[i], done: base.done.map((row) => (row[i] === 2147483647 ? null : row[i])) });
    }
    const c = makeCohort([...plans, ...ghosts], { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.stale).toBe(200);
    expect(s.stages[0].stale).toBe(200);
    expect(s.stages[0].wip).toBe(0);
    expect(s.bottleneck).toBe(1);
    expect(s.pace).toBeCloseTo(100);
    expect(s.reasons.some((r) => /idle/.test(r.text))).toBe(true);
  });

  it('declines to score a tiny cohort whose band straddles the decision', () => {
    const c = makeCohort(
      [
        { arrival: 10, done: [12, 25, 28] },
        { arrival: 10, done: [12, 60, 62] },
        { arrival: 70, done: [72] },
        { arrival: 75, done: [77] },
        { arrival: 80, done: [82] },
      ],
      { deadlineBd: 180, originalDeadlineBd: 180 },
    );
    const s = scoreCohort(c, 90);
    expect(s.stages[s.bottleneck!].lowSignal).toBe(true);
    expect(s.status).toBe('low-signal');
  });

  it('does not flag a reading whose confidence band still includes on-pace', () => {
    // Required ~1/day; observed 11 completions in the window (~71–73%).
    // The 80% band on 11 Poisson events still reaches past 100%.
    const clients = [] as Array<{ arrival: number; done: Array<number | null> }>;
    for (let i = 0; i < 11; i++) clients.push({ arrival: 60, done: [62, T - 1 - i, T - 1 - i] });
    for (let i = 0; i < 30; i++) clients.push({ arrival: T - 6, done: [T - 2 - (i % 5)] });
    const c = makeCohort(clients, { deadlineBd: T + 33, originalDeadlineBd: T + 33, openBd: 0 });
    const s = scoreCohort(c, T);
    const b = s.stages[s.bottleneck!];
    expect(b.pace).toBeLessThan(DEFAULT_CONFIG.thresholds.yellow);
    expect(b.paceHigh).toBeGreaterThan(100);
    expect(s.tier).toBe('ok');
    expect(s.reasons.some((r) => /band/.test(r.text))).toBe(true);
  });

  it('picks the slowest active stage as the bottleneck', () => {
    const clients = [] as Array<{ arrival: number; done: Array<number | null> }>;
    // Stage B: 10/day, 300 waiting. Stage C: 1/day, 100 waiting after B.
    for (let d = T - 29; d <= T; d++) for (let k = 0; k < 10; k++) clients.push({ arrival: d - 12, done: [d - 10, d] });
    for (let d = T - 29; d <= T; d++) clients.push({ arrival: d - 40, done: [d - 38, d - 25, d] });
    for (let k = 0; k < 300; k++) clients.push({ arrival: T - 4, done: [T - 2] });
    const c = makeCohort(clients, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.stages[1].active && s.stages[2].active).toBe(true);
    expect(s.bottleneck).toBe(2);
    expect(s.pace).toBeLessThan(s.stages[1].pace);
  });

  it('detects a sync stall', () => {
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 33, originalDeadlineBd: T + 33, syncedThroughBd: T - 7 });
    const s = scoreCohort(c, T);
    expect(s.data.stall).toBe(true);
    expect(s.data.stallDays).toBeGreaterThanOrEqual(DEFAULT_CONFIG.stallBd);
    expect(s.reasons.some((r) => r.tier === 'data')).toBe(true);
  });

  it('detects a one-day spike', () => {
    const base = steadyCohort(3, 40, T, 100, { deadlineBd: T + 60, originalDeadlineBd: T + 60 });
    const plans = [] as Array<{ arrival: number; done: Array<number | null> }>;
    for (let i = 0; i < base.arrival.length; i++) {
      plans.push({ arrival: base.arrival[i], done: base.done.map((row) => (row[i] === 2147483647 ? null : row[i])) });
    }
    for (let k = 0; k < 60; k++) plans.push({ arrival: T - 30, done: [T - 28, T - 1] });
    const s = scoreCohort(makeCohort(plans, { deadlineBd: T + 60, originalDeadlineBd: T + 60 }), T);
    expect(s.data.spike).toBe(true);
    expect(s.data.spikeBd).toBe(T - 1);
    expect(s.data.spikeCount).toBeGreaterThanOrEqual(60);
  });

  it('never sees events after the as-of day', () => {
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const past = scoreCohort(c, T - 10);
    expect(past.stages[1].completionsInWindow).toBeLessThanOrEqual(10 * past.stages[1].lookbackBd);
    // Clients who arrived after the as-of day are not enrolled yet.
    expect(past.enrolled).toBeLessThan(c.arrival.length);
  });

  it('applies manual overrides without touching the baseline', () => {
    const c = steadyCohort(10, 30, T, 300, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    const before = JSON.stringify(c.stages);
    const s = scoreCohort(c, T, DEFAULT_CONFIG, { c: 13 });
    expect(JSON.stringify(c.stages)).toBe(before);
    expect(STAGES[2].medianBd).toBe(3);
    expect(s.stages[2].overridden).toBe(true);
    expect(s.stages[1].downstreamBd).toBe(13);
    expect(s.stages[1].effectiveWindowBd).toBe(20);
    expect(s.pace).toBeLessThan(scoreCohort(c, T).pace);
  });

  it('keeps urgency on the original timeline when a deadline is extended', () => {
    const c = steadyCohort(10, 30, T, 300, { openBd: 0, deadlineBd: T + 60, originalDeadlineBd: T + 33 });
    const s = scoreCohort(c, T);
    expect(s.totalBd).toBe(T + 33);
    // Urgency is measured against the original plan: the extra 27 days read as
    // less elapsed time, not a reset of the timeline.
    expect(s.elapsedFraction).toBeCloseTo(1 - 60 / 133, 6);
    const unextended = scoreCohort({ ...c, deadlineBd: T + 33 }, T);
    expect(s.urgency).toBeLessThan(unextended.urgency);
  });

  it('reports a finished cohort as complete', () => {
    const c = makeCohort([{ arrival: 1, done: [3, 10, 12] }], { deadlineBd: 50, originalDeadlineBd: 50 });
    const s = scoreCohort(c, 20);
    expect(s.status).toBe('complete');
    expect(s.open).toBe(0);
  });

  it('is deterministic', () => {
    const c = steadyCohort(10, 30, T, 600, { deadlineBd: T + 33, originalDeadlineBd: T + 33 });
    expect(JSON.stringify(scoreCohort(c, T))).toBe(JSON.stringify(scoreCohort(c, T)));
  });
});
