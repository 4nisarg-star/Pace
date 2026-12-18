import { fmtBd } from '../engine/calendar';
import type { CohortScore, Status, Tier } from '../engine/types';
import type { IconName } from './Icon';

export const STATUS_META: Record<Status, { label: string; short: string; icon: IconName; cls: string; rank: number }> = {
  red: { label: 'Critical', short: 'Red', icon: 'octagon', cls: 'red', rank: 0 },
  orange: { label: 'Behind', short: 'Orange', icon: 'alert', cls: 'orange', rank: 1 },
  yellow: { label: 'Watch', short: 'Yellow', icon: 'flag', cls: 'yellow', rank: 2 },
  'low-signal': { label: 'Not scored', short: 'Gray', icon: 'dashed', cls: 'gray', rank: 3 },
  ok: { label: 'On track', short: 'OK', icon: 'check', cls: 'ok', rank: 4 },
  complete: { label: 'Complete', short: 'Done', icon: 'check', cls: 'done', rank: 5 },
};

export const TIER_ACTION: Record<Tier, string> = {
  red: 'Act now. Director is notified automatically.',
  orange: 'Investigate today.',
  yellow: 'Awareness: check on it this week.',
  ok: 'No action needed.',
};

export function fmtScore(x: number): string {
  if (!Number.isFinite(x)) return '—';
  if (x >= 200) return '200+';
  return `${Math.round(x)}`;
}

export function fmtNum(x: number, digits = 0): string {
  if (!Number.isFinite(x)) return '—';
  return x.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function fmtRate(x: number): string {
  if (!Number.isFinite(x)) return '∞';
  if (x === 0) return '0';
  return x >= 10 ? fmtNum(x, 0) : x >= 1 ? fmtNum(x, 1) : fmtNum(x, 2);
}

export function fmtPct(x: number, digits = 0): string {
  if (!Number.isFinite(x)) return '—';
  return `${(x * 100).toFixed(digits)}%`;
}

export function fmtSlack(bd: number): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  if (!Number.isFinite(bd)) return { text: 'No recent completions', tone: 'bad' };
  const n = Math.round(Math.abs(bd));
  if (Math.round(bd) === 0) return { text: 'Right on the deadline', tone: 'neutral' };
  return bd > 0 ? { text: `${n} bd early`, tone: 'good' } : { text: `${n} bd late`, tone: 'bad' };
}

export function fmtDeadline(s: CohortScore, deadlineBd: number): string {
  return `${fmtBd(deadlineBd)} · ${s.bdRemaining} bd`;
}

export function relTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} hr ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
