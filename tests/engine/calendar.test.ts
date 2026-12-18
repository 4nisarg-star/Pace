import { describe, expect, it } from 'vitest';
import { EPOCH, TODAY_BD, bdToDate, calendarDaysBetween, dateToBd, isBusinessDay, isoDate } from '../../src/engine/calendar';

describe('business-day calendar', () => {
  it('starts at the epoch Monday', () => {
    expect(isoDate(bdToDate(0))).toBe(isoDate(EPOCH));
    expect(bdToDate(0).getDay()).toBe(1);
  });

  it('never yields a weekend or holiday', () => {
    for (let i = 0; i < 1000; i++) expect(isBusinessDay(bdToDate(i))).toBe(true);
  });

  it('round-trips business days through dates', () => {
    for (const i of [0, 1, 57, 250, 499, 999]) expect(dateToBd(bdToDate(i))).toBe(i);
  });

  it('rolls weekend events forward to Monday', () => {
    const sat = new Date(2026, 11, 19);
    const mon = new Date(2026, 11, 21);
    expect(dateToBd(sat)).toBe(dateToBd(mon));
  });

  it('skips US federal holidays', () => {
    expect(isBusinessDay(new Date(2026, 11, 25))).toBe(false); // Christmas
    expect(isBusinessDay(new Date(2026, 6, 3))).toBe(false); // July 4 observed
    const dec24 = dateToBd(new Date(2026, 11, 24));
    expect(isoDate(bdToDate(dec24 + 1))).toBe('2026-12-28');
  });

  it('pins today to Friday 18 December 2026', () => {
    expect(isoDate(bdToDate(TODAY_BD))).toBe('2026-12-18');
  });

  it('counts calendar days between business days', () => {
    const fri = dateToBd(new Date(2026, 11, 18));
    expect(calendarDaysBetween(fri, fri + 1)).toBe(3);
  });

  it('rejects out-of-range indices', () => {
    expect(() => bdToDate(-1)).toThrow(RangeError);
    expect(() => bdToDate(1.5)).toThrow(RangeError);
  });
});
