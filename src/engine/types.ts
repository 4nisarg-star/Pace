/** Sentinel completion day: the client has not completed (or never will complete) the stage. */
export const NEVER = 2_147_483_647;

export type StageOwner = 'internal' | 'client' | 'vendor';

export interface StageDef {
  id: string;
  name: string;
  /** Historical median duration in business days (the learned baseline). */
  medianBd: number;
  /** Who does the work. Vendor and client stages cannot be sped up by adding staff. */
  owner: StageOwner;
}

/**
 * One cohort as it would arrive from Salesforce: a set of clients and, for each
 * milestone, the business day each client completed it.
 */
export interface CohortData {
  id: string;
  campaignId: string;
  campaignName: string;
  name: string;
  /** How the cohort is segmented, for display (e.g. "State · CA", "Intake wave 2"). */
  segment: string;
  vendor: string;
  openBd: number;
  deadlineBd: number;
  /**
   * Deadline at the time the cohort opened. Kept so the urgency curve stays
   * continuous if the court extends the deadline later.
   */
  originalDeadlineBd: number;
  stages: StageDef[];
  /** Business day each client signed and entered the pipeline. */
  arrival: Int32Array;
  /** done[s][c]: business day client c completed stage s, or NEVER. */
  done: Int32Array[];
  /**
   * Last business day for which completion events were synced. Events after
   * this day exist in the source system but have not reached the warehouse.
   * Undefined means fully synced.
   */
  syncedThroughBd?: number;
}

export type UrgencyCurve = 'linear' | 'quadratic' | 'step';

export interface ScoringConfig {
  /** Lookback window bounds, business days. */
  minLookbackBd: number;
  maxLookbackBd: number;
  /** Lookback grows until this many completions are expected at the required rate. */
  targetEvents: number;
  /** Below this many expected completions the cohort is "low signal". */
  minEvents: number;
  /** A stage is "active" when it holds at least this share of the cohort's open clients. */
  activeWipShare: number;
  activeWipMin: number;
  /** Overdue clients are assumed to need at least this fraction of the stage median. */
  overdueFloor: number;
  /**
   * A client idle in a stage longer than max(staleMinBd, staleMultiple × median)
   * is "stale": an outreach problem, not a throughput problem. Stale clients are
   * left out of the pace ratio and reported on their own.
   */
  staleMinBd: number;
  staleMultiple: number;
  urgencyCurve: UrgencyCurve;
  /** Adjusted-score cut-offs: below `yellow` is a yellow flag, and so on. */
  thresholds: { yellow: number; orange: number; red: number };
  /** Share of open clients that cannot finish on the historical path. */
  atRisk: { yellow: number; orange: number; red: number };
  /** Business days remaining at which the cohort enters its final stretch. */
  finalStretchBd: number;
  /** Consecutive business days with zero recorded completions that indicate a stall. */
  stallBd: number;
  /** z (Poisson) for a single-day spike to count as a data anomaly. */
  spikeZ: number;
  /** z for the pace confidence band (1.2816 = 80%). */
  ciZ: number;
}

/** Manual duration overrides for one cohort, stage id -> median business days. */
export type StageOverrides = Record<string, number>;

export interface StageScore {
  index: number;
  id: string;
  name: string;
  owner: StageOwner;
  medianBd: number;
  overridden: boolean;
  /** Clients currently waiting in or working this stage (excluding stale). */
  wip: number;
  /** Clients idle in this stage far beyond its typical duration. */
  stale: number;
  /** Clients (enrolled) who have not yet completed this stage. */
  remaining: number;
  /** Sum of median durations of every later stage. */
  downstreamBd: number;
  /** Business days left to finish this stage and still clear the rest of the path. */
  effectiveWindowBd: number;
  lookbackBd: number;
  completionsInWindow: number;
  actualRate: number;
  requiredRate: number;
  /** actual / required, as a percentage. */
  pace: number;
  paceLow: number;
  paceHigh: number;
  expectedEvents: number;
  active: boolean;
  lowSignal: boolean;
  infeasible: boolean;
}

export type Tier = 'ok' | 'yellow' | 'orange' | 'red';
export type Status = Tier | 'low-signal' | 'complete';

export interface Reason {
  tier: Tier | 'info' | 'data';
  text: string;
}

export interface CohortScore {
  cohortId: string;
  asOfBd: number;
  bdRemaining: number;
  totalBd: number;
  elapsedFraction: number;
  enrolled: number;
  completed: number;
  open: number;
  stages: StageScore[];
  bottleneck: number | null;
  /** Bottleneck stage pace, percent. NaN when no stage can be scored. */
  pace: number;
  urgency: number;
  /** Pace with the shortfall amplified by urgency, percent. */
  adjusted: number;
  atRisk: number;
  atRiskShare: number;
  stale: number;
  projection: {
    /** Business days needed at current pace to clear the bottleneck and the path after it. */
    bdNeeded: number;
    finishBd: number;
    /** Positive = early, negative = late, business days. */
    slackBd: number;
    /** Best sustained rate observed for the bottleneck stage, clients / business day. */
    bestRate: number;
    bestFinishBd: number;
    /** Critical-path floor: the longest remaining path among live open clients, business days. */
    pathBoundBd: number;
  };
  data: {
    stall: boolean;
    stallDays: number;
    spike: boolean;
    spikeBd: number | null;
    spikeCount: number;
  };
  finalStretch: boolean;
  status: Status;
  tier: Tier;
  reasons: Reason[];
}
