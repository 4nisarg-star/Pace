/**
 * The pace scoring pipeline.
 *
 *   1. Reconstruct each client's position in the milestone pipeline as of day t.
 *   2. For every stage, compute an effective window (deadline minus the
 *      historical time every later stage needs) and the rate required to clear
 *      the stage inside it.
 *   3. Measure the actual rate over an adaptive lookback window sized to see
 *      enough completions to be statistically meaningful.
 *   4. The cohort's pace is the pace of its bottleneck: the slowest stage that
 *      holds a material share of open clients.
 *   5. Amplify the shortfall (not the score) by deadline urgency.
 *   6. Independently, count clients who cannot finish on the historical path
 *      no matter how fast the team works (the critical-path check).
 *   7. Run data-quality checks (stalls, spikes) and assign a tier.
 *
 * Pure functions only: same inputs, same output.
 */
import { DEFAULT_CONFIG } from './config';
import { clamp, poissonInterval } from './stats';
import {
  NEVER,
  type CohortData,
  type CohortScore,
  type Reason,
  type ScoringConfig,
  type StageOverrides,
  type StageScore,
  type Tier,
  type UrgencyCurve,
} from './types';

/* ------------------------------------------------------------------------ */
/* Urgency                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * Urgency factor as a function of the fraction of the timeline elapsed.
 *
 * The factor scales the *shortfall* below 100% pace. Every curve runs from 0.5
 * at open (a shortfall counts half: ramp-up is noisy and there is time to
 * react) to 2.5 on deadline day. The quadratic curve, the default, is exactly
 * neutral (1.0) at the halfway point and steepens over the final 20%, where
 * interventions have the least time to take effect:
 *
 *   elapsed   0%    25%    50%    80%    90%    100%
 *   factor   0.50   0.63   1.00   1.78   2.12   2.50
 */
export const URGENCY_MIN = 0.5;
export const URGENCY_MAX = 2.5;

export function urgencyFactor(elapsedFraction: number, curve: UrgencyCurve): number {
  const f = clamp(elapsedFraction, 0, 1);
  const span = URGENCY_MAX - URGENCY_MIN;
  switch (curve) {
    case 'linear':
      return URGENCY_MIN + span * f;
    case 'quadratic':
      return URGENCY_MIN + span * f * f;
    case 'step':
      if (f < 0.5) return 0.5;
      if (f < 0.8) return 1.0;
      if (f < 0.9) return 1.75;
      return 2.5;
  }
}

/**
 * Apply urgency to a raw pace score.
 *
 * The shortfall below 100 is multiplied by the urgency factor, so a cohort
 * that is behind looks *worse* as the deadline nears (and somewhat better early
 * on, when the factor is below 1). A cohort at or above 100
 * is left unchanged: being ahead is not more or less true late in the timeline.
 *
 * (The original proposal multiplied the score itself, which made a 75% cohort
 * score 150% on deadline day, the opposite of the intent.)
 */
export function applyUrgency(pace: number, urgency: number): number {
  if (!Number.isFinite(pace)) return pace;
  if (pace >= 100) return pace;
  return Math.max(0, 100 - (100 - pace) * urgency);
}

/* ------------------------------------------------------------------------ */
/* Lookback                                                                  */
/* ------------------------------------------------------------------------ */

/**
 * Choose the lookback window, in business days, for a stage that must
 * complete `requiredRate` clients per business day.
 *
 * The window is the shortest that would contain `targetEvents` completions if
 * the cohort were exactly on pace, bounded to [min, max] and to the days of
 * history the cohort actually has. Fast cohorts get short, responsive windows;
 * slow or small cohorts get longer, steadier ones.
 *
 * The window is about the past. It does not need to be shorter than the time
 * left before the deadline, so it never collapses to 1–2 days near the end.
 */
export function chooseLookback(
  requiredRate: number,
  historyBd: number,
  cfg: Pick<ScoringConfig, 'minLookbackBd' | 'maxLookbackBd' | 'targetEvents'>,
): number {
  const ideal =
    requiredRate > 0 && Number.isFinite(requiredRate)
      ? Math.ceil(cfg.targetEvents / requiredRate)
      : cfg.maxLookbackBd;
  const bounded = clamp(ideal, cfg.minLookbackBd, cfg.maxLookbackBd);
  return Math.max(1, Math.min(bounded, historyBd));
}

/* ------------------------------------------------------------------------ */
/* Prefix sums of completions (cached per cohort)                            */
/* ------------------------------------------------------------------------ */

interface Index {
  /** pref[s][d + 1] = completions of stage s on or before day d. */
  pref: Int32Array[];
  horizon: number;
}

const indexCache = new WeakMap<CohortData, Index>();

function indexOf(c: CohortData): Index {
  const hit = indexCache.get(c);
  if (hit) return hit;
  let horizon = c.deadlineBd + 1;
  for (const row of c.done) for (let i = 0; i < row.length; i++) if (row[i] !== NEVER && row[i] + 1 > horizon) horizon = row[i] + 1;
  const pref = c.done.map((row) => {
    const counts = new Int32Array(horizon + 1);
    for (let i = 0; i < row.length; i++) if (row[i] !== NEVER) counts[row[i] + 1]++;
    for (let d = 1; d <= horizon; d++) counts[d] += counts[d - 1];
    return counts;
  });
  const idx = { pref, horizon };
  indexCache.set(c, idx);
  return idx;
}

/** Completions of stage s on days (a, b]. */
function countBetween(idx: Index, s: number, a: number, b: number): number {
  if (b <= a) return 0;
  const p = idx.pref[s];
  const hi = clamp(b + 1, 0, idx.horizon);
  const lo = clamp(a + 1, 0, idx.horizon);
  return p[hi] - p[lo];
}

/* ------------------------------------------------------------------------ */
/* Tiers                                                                     */
/* ------------------------------------------------------------------------ */

const RANK: Record<Tier, number> = { ok: 0, yellow: 1, orange: 2, red: 3 };
export const maxTier = (a: Tier, b: Tier): Tier => (RANK[a] >= RANK[b] ? a : b);

export function tierFromAdjusted(adjusted: number, cfg: ScoringConfig): Tier {
  if (!Number.isFinite(adjusted)) return 'ok';
  if (adjusted < cfg.thresholds.red) return 'red';
  if (adjusted < cfg.thresholds.orange) return 'orange';
  if (adjusted < cfg.thresholds.yellow) return 'yellow';
  return 'ok';
}

export function tierFromAtRisk(share: number, cfg: ScoringConfig): Tier {
  if (share >= cfg.atRisk.red) return 'red';
  if (share >= cfg.atRisk.orange) return 'orange';
  if (share >= cfg.atRisk.yellow) return 'yellow';
  return 'ok';
}

/* ------------------------------------------------------------------------ */
/* Main entry point                                                          */
/* ------------------------------------------------------------------------ */

export function scoreCohort(
  cohort: CohortData,
  asOfBd: number,
  cfg: ScoringConfig = DEFAULT_CONFIG,
  overrides: StageOverrides = {},
): CohortScore {
  const t = asOfBd;
  const S = cohort.stages.length;
  const idx = indexOf(cohort);
  // Events are visible only up to the sync boundary.
  const visible = Math.min(t, cohort.syncedThroughBd ?? t);

  const medians = cohort.stages.map((st) => overrides[st.id] ?? st.medianBd);
  const downstream = new Array<number>(S).fill(0);
  for (let s = S - 2; s >= 0; s--) downstream[s] = downstream[s + 1] + medians[s + 1];

  const bdRemaining = cohort.deadlineBd - t;
  const totalBd = Math.max(1, cohort.originalDeadlineBd - cohort.openBd);
  const elapsedFraction = clamp(1 - bdRemaining / totalBd, 0, 1);
  const historyBd = Math.max(1, t - cohort.openBd);

  /* ---- 1. Client positions and critical-path feasibility ---------------- */
  const wip = new Array<number>(S).fill(0);
  const staleBy = new Array<number>(S).fill(0);
  const remaining = new Array<number>(S).fill(0);
  let enrolled = 0;
  let completed = 0;
  let atRisk = 0;
  /** Longest expected remaining path among live (non-stale) open clients. */
  let pathBoundBd = 0;
  const n = cohort.arrival.length;
  for (let c = 0; c < n; c++) {
    const arr = cohort.arrival[c];
    if (arr > t) continue;
    enrolled++;
    let cs = -1;
    for (let s = 0; s < S; s++) {
      if (cohort.done[s][c] > visible) {
        cs = s;
        break;
      }
    }
    if (cs === -1) {
      completed++;
      continue;
    }
    const enteredStage = cs === 0 ? arr : cohort.done[cs - 1][c];
    const inStage = t - enteredStage;
    const med = medians[cs];
    const leftInStage = Math.max(med * cfg.overdueFloor, med - inStage);
    if (leftInStage + downstream[cs] > bdRemaining) atRisk++;
    if (inStage > Math.max(cfg.staleMinBd, cfg.staleMultiple * med)) {
      staleBy[cs]++;
      continue;
    }
    if (leftInStage + downstream[cs] > pathBoundBd) pathBoundBd = leftInStage + downstream[cs];
    wip[cs]++;
    for (let s = cs; s < S; s++) remaining[s]++;
  }
  const stale = staleBy.reduce((a, x) => a + x, 0);
  const open = enrolled - completed;

  /* ---- 2–3. Per-stage pace ---------------------------------------------- */
  const activeThreshold = Math.max(cfg.activeWipMin, Math.ceil(cfg.activeWipShare * (open - stale)));
  const stages: StageScore[] = cohort.stages.map((st, s) => {
    const effectiveWindowBd = bdRemaining - downstream[s];
    const rem = remaining[s];
    const infeasible = rem > 0 && effectiveWindowBd <= 0;
    const requiredRate = rem === 0 ? 0 : infeasible ? Infinity : rem / effectiveWindowBd;
    const lookbackBd = chooseLookback(requiredRate, historyBd, cfg);
    const k = countBetween(idx, s, visible - lookbackBd, visible);
    const actualRate = k / lookbackBd;
    let pace: number;
    let paceLow: number;
    let paceHigh: number;
    if (rem === 0) {
      pace = paceLow = paceHigh = NaN;
    } else if (infeasible) {
      pace = paceLow = paceHigh = 0;
    } else {
      const [lo, hi] = poissonInterval(k, cfg.ciZ);
      pace = (actualRate / requiredRate) * 100;
      paceLow = (lo / lookbackBd / requiredRate) * 100;
      paceHigh = (hi / lookbackBd / requiredRate) * 100;
    }
    const expectedEvents = Number.isFinite(requiredRate) ? requiredRate * lookbackBd : Infinity;
    return {
      index: s,
      id: st.id,
      name: st.name,
      owner: st.owner,
      medianBd: medians[s],
      overridden: overrides[st.id] !== undefined,
      wip: wip[s],
      stale: staleBy[s],
      remaining: rem,
      downstreamBd: downstream[s],
      effectiveWindowBd,
      lookbackBd,
      completionsInWindow: k,
      actualRate,
      requiredRate,
      pace,
      paceLow,
      paceHigh,
      expectedEvents,
      active: wip[s] >= activeThreshold && rem > 0,
      lowSignal: expectedEvents < cfg.minEvents,
      infeasible,
    };
  });

  /* ---- 4. Bottleneck ----------------------------------------------------- */
  let bottleneck: number | null = null;
  for (const st of stages) {
    if (!st.active) continue;
    if (bottleneck === null || st.pace < stages[bottleneck].pace) bottleneck = st.index;
  }
  if (bottleneck === null && open > 0) {
    // No stage holds a material share: fall back to the most crowded one.
    let best = -1;
    for (const st of stages) if (st.wip > 0 && (best < 0 || st.wip > stages[best].wip)) best = st.index;
    bottleneck = best >= 0 ? best : null;
  }
  const b = bottleneck === null ? null : stages[bottleneck];
  const pace = b ? b.pace : NaN;

  /* ---- 5. Urgency -------------------------------------------------------- */
  const urgency = urgencyFactor(elapsedFraction, cfg.urgencyCurve);
  const adjusted = applyUrgency(pace, urgency);

  /* ---- Projection -------------------------------------------------------- */
  // A projection can never beat the critical path: however fast the team
  // works, the slowest live client still needs its remaining steps.
  let bdNeeded = NaN;
  let bestRate = 0;
  if (b) {
    bdNeeded = b.actualRate > 0 ? Math.max(b.remaining / b.actualRate + b.downstreamBd, pathBoundBd) : Infinity;
    const W = 10;
    for (let d = cohort.openBd + W; d <= visible; d++) {
      const r = countBetween(idx, b.index, d - W, d) / W;
      if (r > bestRate) bestRate = r;
    }
  }
  const bestNeeded = b && bestRate > 0 ? Math.max(b.remaining / bestRate + b.downstreamBd, pathBoundBd) : Infinity;

  /* ---- 7. Data quality ---------------------------------------------------- */
  let stallDays = 0;
  for (let d = t; d > t - 30 && d > cohort.openBd; d--) {
    let any = 0;
    for (let s = 0; s < S && any === 0; s++) any += countBetween(idx, s, d - 1, Math.min(d, visible));
    if (any > 0) break;
    stallDays++;
  }
  let priorActivity = 0;
  for (let s = 0; s < S; s++) priorActivity += countBetween(idx, s, t - stallDays - 20, t - stallDays);
  // Only a stall if there is live (non-stale) work that should be moving.
  const stall = stallDays >= cfg.stallBd && open - stale >= 5 && priorActivity >= 5;

  let spike = false;
  let spikeBd: number | null = null;
  let spikeCount = 0;
  for (let s = 0; s < S; s++) {
    for (let d = Math.max(cohort.openBd + 21, visible - 4); d <= visible; d++) {
      const today = countBetween(idx, s, d - 1, d);
      const base = countBetween(idx, s, d - 21, d - 1) / 20;
      if (today >= 15 && today > 3 * base && today > base + cfg.spikeZ * Math.sqrt(Math.max(base, 1))) {
        if (today > spikeCount) {
          spike = true;
          spikeBd = d;
          spikeCount = today;
        }
      }
    }
  }

  /* ---- Tiering ----------------------------------------------------------- */
  const reasons: Reason[] = [];
  // Share of the whole cohort, not of open clients: two stragglers out of 250
  // is a different problem from two out of four.
  const atRiskShare = enrolled > 0 ? atRisk / enrolled : 0;
  const finalStretch = bdRemaining <= cfg.finalStretchBd && open > 0;
  let tier: Tier = 'ok';
  let lowSignal = false;

  if (open === 0) {
    // nothing to do
  } else if (!b) {
    lowSignal = true;
    reasons.push({ tier: 'info', text: 'Every open client is stale, so there is no throughput to score.' });
  } else {
    if (b.infeasible) {
      tier = 'red';
      reasons.push({
        tier: 'red',
        text: `${b.remaining} clients have not cleared ${b.name}, and the stages after it historically need ${b.downstreamBd} business days, more than the ${bdRemaining} left.`,
      });
    } else {
      // Evidence gate. Completions are Poisson, so a ratio built on ~15 events
      // carries roughly ±25% noise. Flag only when the point estimate crosses
      // a threshold AND the top of the 80% band is still below 100%, i.e. we
      // are reasonably sure the cohort really is behind, not just unlucky.
      const confidentlyBehind = b.paceHigh < 100;
      const confidentlyOnPace = b.paceLow >= 100;
      const t1 = tierFromAdjusted(adjusted, cfg);
      if (b.lowSignal && !confidentlyOnPace && !(confidentlyBehind && t1 !== 'ok')) {
        lowSignal = true;
        reasons.push({
          tier: 'info',
          text: `Only ${b.expectedEvents.toFixed(1)} completions would be expected in ${b.lookbackBd} business days at the required pace, too few to score reliably (80% band ${Math.round(b.paceLow)}–${Math.round(b.paceHigh)}%). Work from the counts.`,
        });
      } else if (t1 !== 'ok' && !confidentlyBehind) {
        reasons.push({
          tier: 'info',
          text: `${b.name} reads ${Math.round(pace)}% pace, but the 80% band (${Math.round(b.paceLow)}–${Math.round(b.paceHigh)}%) still includes on-pace, so it is not flagged yet.`,
        });
      } else if (t1 !== 'ok') {
        tier = maxTier(tier, t1);
        reasons.push({
          tier: t1,
          text: `${b.name} is clearing ${fmtRate(b.actualRate)}/day against ${fmtRate(b.requiredRate)}/day required: pace ${Math.round(pace)}%, ${Math.round(adjusted)}% after the ×${urgency.toFixed(2)} urgency factor.`,
        });
      }
    }
  }
  if (open > 0) {
    const t2 = tierFromAtRisk(atRiskShare, cfg);
    tier = maxTier(tier, t2);
    if (atRisk > 0) {
      reasons.push({
        tier: t2 === 'ok' ? 'info' : t2,
        text: `${atRisk} client${atRisk === 1 ? '' : 's'} (${(atRiskShare * 100).toFixed(1)}% of the cohort) cannot finish by the deadline even at historical speed for every remaining milestone.`,
      });
    }
  }
  if (stale > 0) {
    const worst = stages.reduce((a, st) => (st.stale > a.stale ? st : a), stages[0]);
    reasons.push({
      tier: 'info',
      text: `${stale} client${stale === 1 ? ' has' : 's have'} been idle far longer than usual (most at ${worst.name}). That needs outreach, so ${stale === 1 ? 'it is' : 'they are'} left out of the pace ratio.`,
    });
  }
  if (stall) {
    reasons.push({
      tier: 'data',
      text: `No completions recorded for ${stallDays} business days while ${open} clients are open. Check the Salesforce sync before trusting this score.`,
    });
  }
  if (spike && spikeBd !== null) {
    reasons.push({
      tier: 'data',
      text: `${spikeCount} completions were recorded in a single day, far above the recent norm. Confirm it is a real bulk delivery and not duplicate records.`,
    });
  }
  if (finalStretch) {
    reasons.push({
      tier: 'info',
      text: `Final stretch: ${bdRemaining} business days left. Work from the client counts, not the ratio.`,
    });
  }

  const status: CohortScore['status'] =
    open === 0 && enrolled > 0 ? 'complete' : tier !== 'ok' ? tier : lowSignal || enrolled === 0 ? 'low-signal' : 'ok';

  return {
    cohortId: cohort.id,
    asOfBd: t,
    bdRemaining,
    totalBd,
    elapsedFraction,
    enrolled,
    completed,
    open,
    stages,
    bottleneck,
    pace,
    urgency,
    adjusted,
    atRisk,
    atRiskShare,
    stale,
    projection: {
      bdNeeded,
      finishBd: t + bdNeeded,
      slackBd: bdRemaining - bdNeeded,
      bestRate,
      bestFinishBd: t + bestNeeded,
      pathBoundBd,
    },
    data: { stall, stallDays, spike, spikeBd, spikeCount },
    finalStretch,
    status,
    tier,
    reasons,
  };
}

export function fmtRate(r: number): string {
  if (!Number.isFinite(r)) return '∞';
  return r >= 10 ? r.toFixed(0) : r >= 1 ? r.toFixed(1) : r.toFixed(2);
}

/** Score a cohort across a range of days (for trend sparklines and replay). */
export function scoreHistory(
  cohort: CohortData,
  fromBd: number,
  toBd: number,
  cfg: ScoringConfig = DEFAULT_CONFIG,
  overrides: StageOverrides = {},
): CohortScore[] {
  const out: CohortScore[] = [];
  for (let d = Math.max(fromBd, cohort.openBd + 1); d <= toBd; d++) out.push(scoreCohort(cohort, d, cfg, overrides));
  return out;
}
