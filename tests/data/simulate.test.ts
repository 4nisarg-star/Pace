import { describe, expect, it } from 'vitest';
import { TODAY_BD } from '../../src/engine/calendar';
import { scoreCohort } from '../../src/engine/scoring';
import { NEVER } from '../../src/engine/types';
import { buildPortfolio } from '../../src/data/simulate';

const portfolio = buildPortfolio();

describe('synthetic portfolio', () => {
  it('is deterministic for a seed', () => {
    const again = buildPortfolio();
    expect(again.cohorts.length).toBe(portfolio.cohorts.length);
    for (let i = 0; i < 5; i++) {
      expect(Array.from(again.cohorts[i].done[3])).toEqual(Array.from(portfolio.cohorts[i].done[3]));
    }
  });

  it('has the expected shape', () => {
    expect(portfolio.campaigns.length).toBe(8);
    expect(portfolio.cohorts.length).toBeGreaterThanOrEqual(50);
    const ids = new Set(portfolio.cohorts.map((c) => c.id));
    expect(ids.size).toBe(portfolio.cohorts.length);
  });

  it('produces internally consistent milestone histories', () => {
    for (const c of portfolio.cohorts) {
      for (let i = 0; i < c.arrival.length; i++) {
        let prev = c.arrival[i];
        for (let s = 0; s < c.stages.length; s++) {
          const d = c.done[s][i];
          if (d === NEVER) {
            for (let k = s; k < c.stages.length; k++) expect(c.done[k][i]).toBe(NEVER);
            break;
          }
          expect(d).toBeGreaterThanOrEqual(prev);
          prev = d;
        }
      }
    }
  });

  it('every active cohort has a deadline after today', () => {
    for (const c of portfolio.cohorts) expect(c.deadlineBd).toBeGreaterThan(TODAY_BD);
  });

  it('flags roughly a fifth of the portfolio today', () => {
    const scores = portfolio.cohorts.map((c) => scoreCohort(c, TODAY_BD));
    const flagged = scores.filter((s) => s.status === 'yellow' || s.status === 'orange' || s.status === 'red').length;
    const rate = flagged / scores.length;
    expect(rate).toBeGreaterThan(0.12);
    expect(rate).toBeLessThan(0.3);
  });

  it('includes the showcase behaviours', () => {
    const scores = new Map(portfolio.cohorts.map((c) => [c.id, scoreCohort(c, TODAY_BD)]));
    const westCoast = portfolio.cohorts.find((c) => c.name === 'West Coast')!;
    expect(scores.get(westCoast.id)!.tier).toBe('red');
    expect(scores.get(westCoast.id)!.finalStretch).toBe(true);
    expect([...scores.values()].some((s) => s.data.stall)).toBe(true);
    expect([...scores.values()].some((s) => s.data.spike)).toBe(true);
    expect([...scores.values()].some((s) => s.status === 'low-signal')).toBe(true);
  });
});

describe('flag rate across seeds', () => {
  it('averages inside the 15–25% target band over 12 independent portfolios', () => {
    const rates: number[] = [];
    for (let seed = 3000; seed < 3012; seed++) {
      const scores = buildPortfolio(seed).cohorts.map((c) => scoreCohort(c, TODAY_BD));
      const active = scores.filter((s) => s.status !== 'complete').length;
      const flagged = scores.filter((s) => s.status === 'yellow' || s.status === 'orange' || s.status === 'red').length;
      rates.push(flagged / active);
    }
    const mean = rates.reduce((a, x) => a + x, 0) / rates.length;
    expect(mean).toBeGreaterThan(0.15);
    expect(mean).toBeLessThan(0.25);
  });
});
