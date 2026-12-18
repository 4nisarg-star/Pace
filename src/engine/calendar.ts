/**
 * Business-day calendar.
 *
 * All pace math runs on business days (Mon–Fri, excluding US federal holidays).
 * Rates measured in business days and deadlines measured in calendar days are
 * not comparable: mixing them understates pace by roughly 5/7 ≈ 29%. Using one
 * unit everywhere removes that bias and removes weekend "zero days" from the
 * lookback window by construction.
 *
 * A business day is addressed by an integer index ("bd") counted from EPOCH.
 */

/** Monday 6 January 2025, local midnight. bd 0. */
export const EPOCH = new Date(2025, 0, 6);

/** US federal holidays (observed dates) 2025–2028. */
const HOLIDAYS = new Set<string>([
  // 2025
  '2025-01-01', '2025-01-20', '2025-02-17', '2025-05-26', '2025-06-19', '2025-07-04',
  '2025-09-01', '2025-10-13', '2025-11-11', '2025-11-27', '2025-12-25',
  // 2026
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25',
  // 2027
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-05-31', '2027-06-18', '2027-07-05',
  '2027-09-06', '2027-10-11', '2027-11-11', '2027-11-25', '2027-12-24',
  // 2028
  '2027-12-31', '2028-01-17', '2028-02-21', '2028-05-29', '2028-06-19', '2028-07-04',
  '2028-09-04', '2028-10-09', '2028-11-10', '2028-11-23', '2028-12-25',
]);

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isBusinessDay(d: Date): boolean {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !HOLIDAYS.has(isoDate(d));
}

function addCalendarDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return out;
}

// Precomputed table: bd index -> Date. 1,200 business days covers 2025–2029.
const MAX_BD = 1200;
const TABLE: Date[] = [];
{
  let d = new Date(EPOCH);
  while (TABLE.length < MAX_BD) {
    if (isBusinessDay(d)) TABLE.push(d);
    d = addCalendarDays(d, 1);
  }
}
const INDEX = new Map<string, number>(TABLE.map((d, i) => [isoDate(d), i]));

/** Calendar date of a business-day index. */
export function bdToDate(bd: number): Date {
  if (bd < 0 || bd >= MAX_BD || !Number.isInteger(bd)) {
    throw new RangeError(`business day ${bd} out of range`);
  }
  return TABLE[bd];
}

/**
 * Business-day index of a date. A weekend or holiday rolls forward to the next
 * business day: an event logged on Saturday counts on Monday.
 */
export function dateToBd(date: Date): number {
  let d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  for (let i = 0; i < 10; i++) {
    const idx = INDEX.get(isoDate(d));
    if (idx !== undefined) return idx;
    d = addCalendarDays(d, 1);
  }
  throw new RangeError(`date ${isoDate(date)} out of calendar range`);
}

/** Calendar days between two business-day indices (b - a). */
export function calendarDaysBetween(a: number, b: number): number {
  const ms = bdToDate(b).getTime() - bdToDate(a).getTime();
  return Math.round(ms / 86_400_000);
}

const FMT_SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const FMT_LONG = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export function fmtBd(bd: number, long = false): string {
  if (!Number.isFinite(bd) || bd < 0 || bd >= MAX_BD) return '—';
  return (long ? FMT_LONG : FMT_SHORT).format(bdToDate(bd));
}

/** The app's "today": Friday 18 December 2026. Fixed so the demo is reproducible. */
export const TODAY_BD = dateToBd(new Date(2026, 11, 18));
