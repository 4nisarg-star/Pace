import { describe, expect, it } from 'vitest';
import { normalCdf, normalQuantile, poissonCdf, poissonInterval, randPoisson, rng, seedOf } from '../../src/engine/stats';

describe('stats', () => {
  it('rng is deterministic per seed', () => {
    const a = rng(42);
    const b = rng(42);
    const c = rng(43);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
  });

  it('seedOf hashes strings stably', () => {
    expect(seedOf('cohort-1')).toBe(seedOf('cohort-1'));
    expect(seedOf('cohort-1')).not.toBe(seedOf('cohort-2'));
  });

  it('normalCdf matches known values', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(77.4, 90, 15)).toBeCloseTo(0.2, 2);
  });

  it('normalQuantile inverts normalCdf', () => {
    for (const p of [0.01, 0.2, 0.5, 0.8, 0.99]) expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 6);
  });

  it('poissonCdf sums to known values', () => {
    expect(poissonCdf(0, 2)).toBeCloseTo(Math.exp(-2), 10);
    expect(poissonCdf(2, 2)).toBeCloseTo(Math.exp(-2) * (1 + 2 + 2), 10);
    expect(poissonCdf(-1, 3)).toBe(0);
  });

  it('poissonInterval has close to nominal 80% coverage', () => {
    const z = 1.2816;
    for (const lambda of [3, 8, 20, 60]) {
      let covered = 0;
      for (let k = 0; k < 400; k++) {
        const p = poissonCdf(k, lambda) - poissonCdf(k - 1, lambda);
        const [lo, hi] = poissonInterval(k, z);
        if (lo <= lambda && lambda <= hi) covered += p;
      }
      expect(covered).toBeGreaterThan(0.76);
      expect(covered).toBeLessThan(0.93);
    }
  });

  it('randPoisson has the right mean', () => {
    const r = rng(7);
    let s = 0;
    for (let i = 0; i < 20000; i++) s += randPoisson(r, 4);
    expect(s / 20000).toBeCloseTo(4, 1);
  });
});
