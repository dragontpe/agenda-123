import { describe, test, expect } from 'vitest';
import { formatWhen, parseDate } from './date-parser.js';

// Fixed anchor for deterministic tests — a Friday.
const ANCHOR = new Date(2026, 3, 17, 10, 0, 0); // Apr 17, 2026 10:00

function dmy(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

describe('parseDate', () => {
  test('today', () => {
    const r = parseDate('Pay bills today', ANCHOR);
    expect(r).not.toBeNull();
    expect(dmy(r!.date)).toBe('2026-04-17');
  });

  test('tomorrow', () => {
    const r = parseDate('Call Dave tomorrow', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-18');
  });

  test('yesterday', () => {
    const r = parseDate('Paid yesterday', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-16');
  });

  test('tonight is today evening', () => {
    const r = parseDate('Dinner tonight', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-17');
    expect(r!.date.getHours()).toBe(19);
  });

  test('next Monday from Friday', () => {
    const r = parseDate('Review next Monday', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-20'); // next Mon after Apr 17 Fri
  });

  test('last Friday from Friday', () => {
    const r = parseDate('Saw last Friday', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-10'); // a week ago
  });

  test('in 2 weeks', () => {
    const r = parseDate('Due in 2 weeks', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-05-01');
  });

  test('in a fortnight', () => {
    const r = parseDate('Meet in a fortnight', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-05-01');
  });

  test('3 days ago', () => {
    const r = parseDate('Posted 3 days ago', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-14');
  });

  test('month-name date', () => {
    const r = parseDate('Meeting April 22', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-22');
  });

  test('month-name date with year', () => {
    const r = parseDate('Conference October 5, 2027', ANCHOR);
    expect(dmy(r!.date)).toBe('2027-10-05');
  });

  test('ISO date', () => {
    const r = parseDate('Deadline 2026-06-30', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-06-30');
  });

  test('US-style date', () => {
    const r = parseDate('Ship 5/1', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-05-01');
  });

  test('weekday alone (Wednesday) falls on next Wed from Fri anchor', () => {
    const r = parseDate('Call Wednesday', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-22');
  });

  test('time only → today at that time', () => {
    const r = parseDate('Stand-up at 10am', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-17');
    expect(r!.date.getHours()).toBe(10);
  });

  test('date + time combined', () => {
    const r = parseDate('Meet tomorrow at 3pm', ANCHOR);
    expect(dmy(r!.date)).toBe('2026-04-18');
    expect(r!.date.getHours()).toBe(15);
  });

  test('no date phrase → null', () => {
    expect(parseDate('hello world', ANCHOR)).toBeNull();
    expect(parseDate('Call Dave about budget', ANCHOR)).toBeNull();
  });
});

describe('formatWhen', () => {
  const now = new Date(2026, 3, 17, 10, 0, 0); // Apr 17 Fri 10am

  test('today', () => {
    const whenSec = Math.floor(new Date(2026, 3, 17, 14, 0, 0).getTime() / 1000);
    expect(formatWhen(whenSec, now)).toMatch(/^Today/);
  });

  test('tomorrow', () => {
    const whenSec = Math.floor(new Date(2026, 3, 18, 9, 0, 0).getTime() / 1000);
    expect(formatWhen(whenSec, now)).toMatch(/^Tomorrow/);
  });

  test('same week → weekday name', () => {
    const whenSec = Math.floor(new Date(2026, 3, 22, 9, 0, 0).getTime() / 1000);
    expect(formatWhen(whenSec, now)).toMatch(/^Wed/);
  });

  test('further out → month/day', () => {
    const whenSec = Math.floor(new Date(2026, 5, 15, 9, 0, 0).getTime() / 1000);
    expect(formatWhen(whenSec, now)).toMatch(/Jun/);
  });
});
