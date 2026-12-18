/**
 * Attorney brief.
 *
 * Attorneys receive a short summary, never raw operational data, and never
 * recommended next steps (a design decision: operations does not give legal
 * advice). In production the structured payload below would be passed to an
 * LLM to draft the prose. Here a deterministic template drafts it, so the demo
 * needs no API key and every sentence is traceable to a number.
 */
import { bdToDate, fmtBd } from '../engine/calendar';
import type { CohortData, CohortScore } from '../engine/types';
import type { ThreadEntry } from '../state/store';

export interface Brief {
  generatedAt: string;
  title: string;
  subtitle: string;
  summary: string;
  cause: string;
  timeline: string;
  /** Business-day indices; NaN if it cannot be estimated. */
  deadlineBd: number;
  currentFinishBd: number;
  bestFinishBd: number;
  figures: { enrolled: number; open: number; atRisk: number; bdRemaining: number };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function finishPhrase(bd: number, deadline: number): string {
  if (!Number.isFinite(bd)) return 'cannot be estimated, because no completions were recorded in the measurement window';
  const late = Math.round(bd - deadline);
  const date = fmtBd(Math.round(bd), true);
  if (late <= 0) return `about ${date}, before the deadline`;
  return `about ${date}, ${plural(late, 'business day')} after the deadline`;
}

export function generateBrief(cohort: CohortData, s: CohortScore, thread: ThreadEntry[], generatedAt: string): Brief {
  const b = s.bottleneck !== null ? s.stages[s.bottleneck] : null;
  const deadline = cohort.deadlineBd;
  const summary =
    `${plural(s.open, 'client')} of ${s.enrolled.toLocaleString()} in the ${cohort.name} cohort of ${cohort.campaignName} have not completed the steps required before filing. ` +
    `The cohort's filing deadline is ${fmtBd(deadline, true)}, ${plural(s.bdRemaining, 'business day')} away. ` +
    (s.atRisk > 0
      ? `${plural(s.atRisk, 'client')} cannot meet that date even if every remaining step takes only its usual time.`
      : 'No individual client is yet past the point where the usual timing would still meet the date.');

  const ops = [...thread].reverse().find((t) => t.role === 'director') ?? [...thread].reverse().find((t) => t.role === 'analyst');
  const cause =
    (b
      ? `The delay is concentrated at ${b.name.toLowerCase()}${b.owner === 'vendor' ? `, which depends on ${cohort.vendor}` : b.owner === 'client' ? ', which depends on client responses' : ''}. ` +
        `Over the last ${plural(b.lookbackBd, 'business day')} the cohort cleared ${b.actualRate.toFixed(1)} clients a day at this step; ${Number.isFinite(b.requiredRate) ? `${b.requiredRate.toFixed(1)} a day are needed` : 'the remaining time is shorter than the steps that follow it'}. `
      : '') + (ops ? `Operations reports: “${ops.text}”` : '');

  const timeline =
    `At the current pace the cohort would finish ${finishPhrase(s.projection.finishBd, deadline)}. ` +
    (s.projection.bestRate > 0
      ? `At the fastest pace this cohort has sustained for two weeks (${s.projection.bestRate.toFixed(1)} a day), it would finish ${finishPhrase(s.projection.bestFinishBd, deadline)}.`
      : '') +
    (s.projection.pathBoundBd > s.bdRemaining
      ? ` Pace alone cannot close the gap: the slowest remaining clients still need about ${plural(Math.ceil(s.projection.pathBoundBd), 'business day')} for their outstanding steps at usual timing.`
      : '');

  return {
    generatedAt,
    title: `Operational delay: ${cohort.name}`,
    subtitle: `${cohort.campaignName} · deadline ${fmtBd(deadline, true)}`,
    summary,
    cause,
    timeline,
    deadlineBd: deadline,
    currentFinishBd: s.projection.finishBd,
    bestFinishBd: s.projection.bestFinishBd,
    figures: { enrolled: s.enrolled, open: s.open, atRisk: s.atRisk, bdRemaining: s.bdRemaining },
  };
}

/** Calendar date for display, tolerant of projections beyond the calendar table. */
export function safeDate(bd: number): Date | null {
  if (!Number.isFinite(bd)) return null;
  try {
    return bdToDate(Math.round(bd));
  } catch {
    return null;
  }
}
