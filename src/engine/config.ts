import type { ScoringConfig } from './types';

/**
 * Default scoring parameters. Every number here is justified in
 * docs/methodology.md and exercised by tests/engine.
 */
export const DEFAULT_CONFIG: ScoringConfig = {
  // Lookback: at least one business week (so one bad day moves the score by at
  // most 1/5 of its value), at most four weeks (so the score still reacts).
  minLookbackBd: 5,
  maxLookbackBd: 20,
  // Poisson noise on k events has relative SD 1/sqrt(k): 15 events ≈ ±26%,
  // 4 events ≈ ±50%. Below 4 expected events a ratio is not worth showing.
  targetEvents: 15,
  minEvents: 4,
  activeWipShare: 0.1,
  activeWipMin: 2,
  overdueFloor: 0.25,
  staleMinBd: 15,
  staleMultiple: 4,
  urgencyCurve: 'quadratic',
  // Calibrated in docs/methodology.md (Problem 4) for a ~20% total flag rate.
  thresholds: { yellow: 75, orange: 50, red: 35 },
  atRisk: { yellow: 0.02, orange: 0.05, red: 0.1 },
  finalStretchBd: 5,
  stallBd: 5,
  spikeZ: 6,
  ciZ: 1.2816,
};
