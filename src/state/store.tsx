/**
 * App state: the as-of day (for replay), the urgency curve, per-cohort manual
 * overrides, and the escalation workflow. Persisted to localStorage so the
 * demo survives a reload. Scores are derived, never stored.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { generateBrief, type Brief } from '../brief/brief';
import { buildPortfolio, type Portfolio } from '../data/simulate';
import { TODAY_BD } from '../engine/calendar';
import { DEFAULT_CONFIG } from '../engine/config';
import { scoreCohort } from '../engine/scoring';
import type { CohortData, CohortScore, ScoringConfig, StageOverrides, UrgencyCurve } from '../engine/types';

export type Role = 'analyst' | 'director' | 'attorney' | 'system';

export interface ThreadEntry {
  role: Role;
  text: string;
  at: string; // ISO timestamp
}

export type EscalationStatus = 'director' | 'legal' | 'resolved';

export interface Escalation {
  id: string;
  cohortId: string;
  status: EscalationStatus;
  openedAt: string;
  /** Score at the moment of escalation, so the record does not drift. */
  snapshot: { asOfBd: number; adjusted: number; pace: number; tier: string; bdRemaining: number; open: number; atRisk: number };
  thread: ThreadEntry[];
  brief?: Brief;
  acknowledged?: boolean;
}

interface State {
  asOfBd: number;
  curve: UrgencyCurve;
  overrides: Record<string, StageOverrides>;
  escalations: Escalation[];
  reviewed: Record<string, string>;
}

type Action =
  | { type: 'asOf'; bd: number }
  | { type: 'curve'; curve: UrgencyCurve }
  | { type: 'override'; cohortId: string; stageId: string; value: number | null }
  | { type: 'escalate'; escalation: Escalation }
  | { type: 'note'; id: string; entry: ThreadEntry }
  | { type: 'status'; id: string; status: EscalationStatus; entry?: ThreadEntry; brief?: Brief }
  | { type: 'acknowledge'; id: string }
  | { type: 'reviewed'; cohortId: string; at: string | null }
  | { type: 'reset'; state: State };

const STORAGE_KEY = 'litops-pace:v1';

function reducer(state: State, a: Action): State {
  switch (a.type) {
    case 'asOf':
      return { ...state, asOfBd: a.bd };
    case 'curve':
      return { ...state, curve: a.curve };
    case 'override': {
      const cur = { ...(state.overrides[a.cohortId] ?? {}) };
      if (a.value === null) delete cur[a.stageId];
      else cur[a.stageId] = a.value;
      const overrides = { ...state.overrides, [a.cohortId]: cur };
      if (Object.keys(cur).length === 0) delete overrides[a.cohortId];
      return { ...state, overrides };
    }
    case 'escalate':
      return { ...state, escalations: [a.escalation, ...state.escalations] };
    case 'note':
      return {
        ...state,
        escalations: state.escalations.map((e) => (e.id === a.id ? { ...e, thread: [...e.thread, a.entry] } : e)),
      };
    case 'status':
      return {
        ...state,
        escalations: state.escalations.map((e) =>
          e.id === a.id
            ? { ...e, status: a.status, thread: a.entry ? [...e.thread, a.entry] : e.thread, brief: a.brief ?? e.brief }
            : e,
        ),
      };
    case 'acknowledge':
      return { ...state, escalations: state.escalations.map((e) => (e.id === a.id ? { ...e, acknowledged: true } : e)) };
    case 'reviewed': {
      const reviewed = { ...state.reviewed };
      if (a.at) reviewed[a.cohortId] = a.at;
      else delete reviewed[a.cohortId];
      return { ...state, reviewed };
    }
    case 'reset':
      return a.state;
  }
}

/* ------------------------------------------------------------------------ */

export interface Store {
  portfolio: Portfolio;
  cohortById: Map<string, CohortData>;
  state: State;
  config: ScoringConfig;
  scores: Map<string, CohortScore>;
  today: number;
  setAsOf: (bd: number) => void;
  setCurve: (c: UrgencyCurve) => void;
  setOverride: (cohortId: string, stageId: string, value: number | null) => void;
  escalate: (cohortId: string, note: string) => string;
  addNote: (id: string, role: Role, text: string) => void;
  resolve: (id: string, role: Role, text: string) => void;
  escalateToLegal: (id: string, text: string) => void;
  acknowledge: (id: string) => void;
  markReviewed: (cohortId: string, reviewed: boolean) => void;
  resetDemo: () => void;
}

const Ctx = createContext<Store | null>(null);

const portfolio = buildPortfolio();
const cohortById = new Map(portfolio.cohorts.map((c) => [c.id, c]));

function snapshotOf(s: CohortScore): Escalation['snapshot'] {
  return { asOfBd: s.asOfBd, adjusted: s.adjusted, pace: s.pace, tier: s.tier, bdRemaining: s.bdRemaining, open: s.open, atRisk: s.atRisk };
}

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3_600_000).toISOString();
}

/** Two escalations already in flight, so the director and attorney views have content. */
function seedState(): State {
  const base: State = { asOfBd: TODAY_BD, curve: DEFAULT_CONFIG.urgencyCurve, overrides: {}, escalations: [], reviewed: {} };
  const west = portfolio.cohorts.find((c) => c.name === 'West Coast');
  const ny = portfolio.cohorts.find((c) => c.campaignId === 'auto' && c.name === 'New York');
  if (west) {
    const s = scoreCohort(west, TODAY_BD);
    base.escalations.push({
      id: 'esc-west',
      cohortId: west.id,
      status: 'director',
      openedAt: hoursAgo(3),
      snapshot: snapshotOf(s),
      thread: [
        {
          role: 'analyst',
          at: hoursAgo(3),
          text: `${s.atRisk} clients are still waiting on medical records. ${west.vendor} confirmed the requests went out, but nothing has come back in four weeks. Re-requests are in, but with ${s.bdRemaining} business days left the normal 30-day turnaround cannot land in time. This needs vendor pressure above my level.`,
        },
      ],
    });
  }
  if (ny) {
    const s = scoreCohort(ny, TODAY_BD);
    const esc: Escalation = {
      id: 'esc-ny',
      cohortId: ny.id,
      status: 'legal',
      openedAt: hoursAgo(26),
      snapshot: snapshotOf(s),
      thread: [
        {
          role: 'analyst',
          at: hoursAgo(26),
          text: `Records turnaround from ${ny.vendor} has stretched to roughly 1.6× its usual time since October, and the review team is at capacity. ${s.atRisk} clients cannot clear the remaining milestones before the deadline on current timing.`,
        },
        {
          role: 'director',
          at: hoursAgo(22),
          text: 'Confirmed with the vendor account lead: their backlog will not clear before the filing date. Moving two reviewers over from the Ohio cohort, but some clients will still miss. Escalating to legal so the team can weigh an extension request.',
        },
      ],
    };
    esc.brief = generateBrief(ny, s, esc.thread, hoursAgo(22));
    base.escalations.push(esc);
  }
  return base;
}

function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as State;
      if (parsed && Array.isArray(parsed.escalations)) return { ...seedState(), ...parsed, asOfBd: TODAY_BD };
    }
  } catch {
    /* fall through to the seed */
  }
  return seedState();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load);

  useEffect(() => {
    const { asOfBd: _ignored, ...persist } = state;
    void _ignored;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persist));
    } catch {
      /* storage full or blocked: the demo still works, it just will not persist */
    }
  }, [state]);

  const config = useMemo<ScoringConfig>(() => ({ ...DEFAULT_CONFIG, urgencyCurve: state.curve }), [state.curve]);

  const scores = useMemo(() => {
    const m = new Map<string, CohortScore>();
    for (const c of portfolio.cohorts) m.set(c.id, scoreCohort(c, state.asOfBd, config, state.overrides[c.id]));
    return m;
  }, [state.asOfBd, config, state.overrides]);

  const now = () => new Date().toISOString();

  const escalate = useCallback(
    (cohortId: string, note: string) => {
      const s = scores.get(cohortId)!;
      const id = `esc-${cohortId}-${Date.now().toString(36)}`;
      dispatch({
        type: 'escalate',
        escalation: { id, cohortId, status: 'director', openedAt: now(), snapshot: snapshotOf(s), thread: [{ role: 'analyst', text: note, at: now() }] },
      });
      return id;
    },
    [scores],
  );

  const escalateToLegal = useCallback(
    (id: string, text: string) => {
      const esc = state.escalations.find((e) => e.id === id);
      if (!esc) return;
      const cohort = cohortById.get(esc.cohortId)!;
      const entry: ThreadEntry = { role: 'director', text, at: now() };
      const brief = generateBrief(cohort, scores.get(esc.cohortId)!, [...esc.thread, entry], now());
      dispatch({ type: 'status', id, status: 'legal', entry, brief });
    },
    [state.escalations, scores],
  );

  const store: Store = {
    portfolio,
    cohortById,
    state,
    config,
    scores,
    today: TODAY_BD,
    setAsOf: (bd) => dispatch({ type: 'asOf', bd }),
    setCurve: (curve) => dispatch({ type: 'curve', curve }),
    setOverride: (cohortId, stageId, value) => dispatch({ type: 'override', cohortId, stageId, value }),
    escalate,
    addNote: (id, role, text) => dispatch({ type: 'note', id, entry: { role, text, at: now() } }),
    resolve: (id, role, text) => dispatch({ type: 'status', id, status: 'resolved', entry: { role, text, at: now() } }),
    escalateToLegal,
    acknowledge: (id) => dispatch({ type: 'acknowledge', id }),
    markReviewed: (cohortId, reviewed) => dispatch({ type: 'reviewed', cohortId, at: reviewed ? now() : null }),
    resetDemo: () => {
      localStorage.removeItem(STORAGE_KEY);
      dispatch({ type: 'reset', state: seedState() });
    },
  };

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

/** The open (not resolved) escalation for a cohort, if any. */
export function openEscalationFor(store: Store, cohortId: string): Escalation | undefined {
  return store.state.escalations.find((e) => e.cohortId === cohortId && e.status !== 'resolved');
}
