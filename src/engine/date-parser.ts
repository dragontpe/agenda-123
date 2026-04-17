// Agenda 123 — natural language date parser
// Source: SPEC.md §3.8 (subset)
//
// Deterministic, pattern-driven. Scans an input string for the *first*
// date-like phrase and returns a concrete Date (with time). Phase 3 scope
// covers the common cases — no recurring, no working-days math, no ordinals.

export interface ParsedDate {
  date: Date;
  /** The raw substring that matched, for debugging/UI hints */
  match: string;
}

const WEEKDAYS = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday',
];
const WEEKDAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const MONTHS_SHORT = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];

// Default times for non-specific phrases
const DEFAULT_HOUR = 9;
const MORNING_HOUR = 9;
const AFTERNOON_HOUR = 14;
const EVENING_HOUR = 19;

function atTime(d: Date, hour: number, minute = 0): Date {
  const out = new Date(d);
  out.setHours(hour, minute, 0, 0);
  return out;
}

function addDays(anchor: Date, days: number): Date {
  const d = new Date(anchor);
  d.setDate(d.getDate() + days);
  return atTime(d, DEFAULT_HOUR);
}

function addMonths(anchor: Date, months: number): Date {
  const d = new Date(anchor);
  d.setMonth(d.getMonth() + months);
  return atTime(d, DEFAULT_HOUR);
}

function nextWeekday(anchor: Date, weekday: number, direction: 'next' | 'last'): Date {
  const d = new Date(anchor);
  const current = d.getDay();
  let diff: number;
  if (direction === 'next') {
    diff = (weekday - current + 7) % 7;
    if (diff === 0) diff = 7; // "next Monday" when today is Monday => 7 days later
  } else {
    diff = -((current - weekday + 7) % 7);
    if (diff === 0) diff = -7;
  }
  d.setDate(d.getDate() + diff);
  return atTime(d, DEFAULT_HOUR);
}

function applyTimeTo(date: Date, timeSpec: { hour: number; minute: number }): Date {
  return atTime(date, timeSpec.hour, timeSpec.minute);
}

// Extract a trailing time like "at 3pm", "3:30pm", "at 10am", "10:00 AM"
function extractTime(input: string): {
  time: { hour: number; minute: number } | null;
  stripped: string;
} {
  const re = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i;
  const m = input.match(re);
  if (!m) return { time: null, stripped: input };
  let hour = parseInt(m[1]!, 10);
  const minute = m[2] ? parseInt(m[2], 10) : 0;
  const ampm = m[3]!.toLowerCase().replace(/\./g, '');
  if (ampm.startsWith('p') && hour < 12) hour += 12;
  if (ampm.startsWith('a') && hour === 12) hour = 0;
  return {
    time: { hour, minute },
    stripped: input.replace(re, ''),
  };
}

// ── Pattern handlers ──────────────────────────────────────────────────────

type PatternHandler = (
  input: string,
  anchor: Date
) => ParsedDate | null;

const patterns: PatternHandler[] = [
  // ISO: 2026-04-22 optionally with time
  (input, _anchor) => {
    const re = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/;
    const m = input.match(re);
    if (!m) return null;
    const y = parseInt(m[1]!, 10);
    const mo = parseInt(m[2]!, 10) - 1;
    const d = parseInt(m[3]!, 10);
    const date = atTime(new Date(y, mo, d), DEFAULT_HOUR);
    return { date, match: m[0] };
  },

  // US-style M/D or M/D/YYYY
  (input, anchor) => {
    const re = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;
    const m = input.match(re);
    if (!m) return null;
    const mo = parseInt(m[1]!, 10) - 1;
    const d = parseInt(m[2]!, 10);
    if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
    let y = m[3] ? parseInt(m[3], 10) : anchor.getFullYear();
    if (y < 100) y += 2000;
    const date = atTime(new Date(y, mo, d), DEFAULT_HOUR);
    return { date, match: m[0] };
  },

  // today / tonight / tomorrow / yesterday
  (input, anchor) => {
    const re = /\b(today|tonite|tonight|tomorrow|tmrw|tmrrw|yesterday)\b/i;
    const m = input.match(re);
    if (!m) return null;
    const word = m[1]!.toLowerCase();
    let date: Date;
    if (word === 'today') date = atTime(anchor, DEFAULT_HOUR);
    else if (word === 'tonite' || word === 'tonight') date = atTime(anchor, EVENING_HOUR);
    else if (word === 'yesterday') date = addDays(anchor, -1);
    else date = addDays(anchor, 1); // tomorrow / tmrw / tmrrw
    return { date, match: m[0] };
  },

  // "this morning / afternoon / evening"
  (input, anchor) => {
    const re = /\bthis\s+(morning|afternoon|evening|week|month|year)\b/i;
    const m = input.match(re);
    if (!m) return null;
    const word = m[1]!.toLowerCase();
    if (word === 'morning') return { date: atTime(anchor, MORNING_HOUR), match: m[0] };
    if (word === 'afternoon') return { date: atTime(anchor, AFTERNOON_HOUR), match: m[0] };
    if (word === 'evening') return { date: atTime(anchor, EVENING_HOUR), match: m[0] };
    if (word === 'week') {
      // End of this week = Friday
      return { date: nextWeekday(anchor, 5, 'next'), match: m[0] };
    }
    if (word === 'month') {
      const d = new Date(anchor);
      d.setMonth(d.getMonth() + 1, 0); // last day of current month
      return { date: atTime(d, DEFAULT_HOUR), match: m[0] };
    }
    if (word === 'year') {
      const d = new Date(anchor.getFullYear(), 11, 31);
      return { date: atTime(d, DEFAULT_HOUR), match: m[0] };
    }
    return null;
  },

  // next/last weekday (e.g. "next Tuesday")
  (input, anchor) => {
    const re = new RegExp(
      `\\b(next|last|this)\\s+(${WEEKDAYS.concat(WEEKDAY_SHORT).join('|')})\\b`,
      'i'
    );
    const m = input.match(re);
    if (!m) return null;
    const dir = m[1]!.toLowerCase() as 'next' | 'last' | 'this';
    const dayName = m[2]!.toLowerCase();
    let dow = WEEKDAYS.indexOf(dayName);
    if (dow < 0) dow = WEEKDAY_SHORT.indexOf(dayName);
    if (dow < 0) return null;
    const d = dir === 'last'
      ? nextWeekday(anchor, dow, 'last')
      : nextWeekday(anchor, dow, 'next');
    return { date: d, match: m[0] };
  },

  // bare weekday like "Monday" meaning this or next Monday
  (input, anchor) => {
    const re = new RegExp(
      `\\b(${WEEKDAYS.concat(WEEKDAY_SHORT).join('|')})\\b`,
      'i'
    );
    const m = input.match(re);
    if (!m) return null;
    const dayName = m[1]!.toLowerCase();
    let dow = WEEKDAYS.indexOf(dayName);
    if (dow < 0) dow = WEEKDAY_SHORT.indexOf(dayName);
    if (dow < 0) return null;
    // "this Monday" when today is Monday = today; otherwise next occurrence
    const current = anchor.getDay();
    if (dow === current) return { date: atTime(anchor, DEFAULT_HOUR), match: m[0] };
    return { date: nextWeekday(anchor, dow, 'next'), match: m[0] };
  },

  // "in N day/week/month(s)"
  (input, anchor) => {
    const re = /\bin\s+(\d+|a|an)\s+(day|days|week|weeks|month|months|fortnight)\b/i;
    const m = input.match(re);
    if (!m) return null;
    const n = m[1]!.toLowerCase();
    const count = (n === 'a' || n === 'an') ? 1 : parseInt(n, 10);
    const unit = m[2]!.toLowerCase();
    let date: Date;
    if (unit.startsWith('day')) date = addDays(anchor, count);
    else if (unit.startsWith('week')) date = addDays(anchor, count * 7);
    else if (unit.startsWith('month')) date = addMonths(anchor, count);
    else if (unit === 'fortnight') date = addDays(anchor, 14);
    else return null;
    return { date, match: m[0] };
  },

  // "N day/week/month(s) ago"
  (input, anchor) => {
    const re = /\b(\d+|a|an)\s+(day|days|week|weeks|month|months)\s+ago\b/i;
    const m = input.match(re);
    if (!m) return null;
    const n = m[1]!.toLowerCase();
    const count = (n === 'a' || n === 'an') ? 1 : parseInt(n, 10);
    const unit = m[2]!.toLowerCase();
    let date: Date;
    if (unit.startsWith('day')) date = addDays(anchor, -count);
    else if (unit.startsWith('week')) date = addDays(anchor, -count * 7);
    else if (unit.startsWith('month')) date = addMonths(anchor, -count);
    else return null;
    return { date, match: m[0] };
  },

  // Month-name date: "April 22", "Apr 22", "22 April", "22 Apr"
  (input, anchor) => {
    const monthPattern = MONTHS.concat(MONTHS_SHORT).join('|');
    const reMonthFirst = new RegExp(
      `\\b(${monthPattern})\\s+(\\d{1,2})(?:,?\\s*(\\d{4}))?\\b`,
      'i'
    );
    const reDayFirst = new RegExp(
      `\\b(\\d{1,2})\\s+(${monthPattern})(?:,?\\s*(\\d{4}))?\\b`,
      'i'
    );
    const mMonthFirst = input.match(reMonthFirst);
    const mDayFirst = input.match(reDayFirst);

    let monthStr: string;
    let dayStr: string;
    let yearStr: string | undefined;
    let matchText: string;

    if (mMonthFirst) {
      monthStr = mMonthFirst[1]!;
      dayStr = mMonthFirst[2]!;
      yearStr = mMonthFirst[3];
      matchText = mMonthFirst[0];
    } else if (mDayFirst) {
      dayStr = mDayFirst[1]!;
      monthStr = mDayFirst[2]!;
      yearStr = mDayFirst[3];
      matchText = mDayFirst[0];
    } else {
      return null;
    }

    const monthLower = monthStr.toLowerCase();
    let mo = MONTHS.indexOf(monthLower);
    if (mo < 0) mo = MONTHS_SHORT.indexOf(monthLower);
    if (mo < 0) return null;
    const d = parseInt(dayStr, 10);
    const y = yearStr ? parseInt(yearStr, 10) : anchor.getFullYear();
    const date = atTime(new Date(y, mo, d), DEFAULT_HOUR);
    return { date, match: matchText };
  },
];

/**
 * Parse the first natural-language date phrase in `input` relative to `anchor`.
 * Returns null if nothing recognizable is found.
 */
export function parseDate(
  input: string,
  anchor: Date = new Date()
): ParsedDate | null {
  // Handle time-of-day separately: we apply the time to whatever date phrase matches,
  // or set "today" if only a time is present.
  const { time, stripped } = extractTime(input);

  for (const handler of patterns) {
    const result = handler(stripped, anchor);
    if (result) {
      return {
        date: time ? applyTimeTo(result.date, time) : result.date,
        match: result.match,
      };
    }
  }

  // Time-only ("at 3pm") → today at that time
  if (time) {
    return {
      date: atTime(anchor, time.hour, time.minute),
      match: '(time only)',
    };
  }

  return null;
}

/** Human-friendly formatter for when-date column. */
export function formatWhen(when: number, now: Date = new Date()): string {
  const d = new Date(when * 1000);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const days = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );

  const timeStr = d.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  const hasMeaningfulTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  const timeSuffix =
    hasMeaningfulTime && (days === 0 || days === 1 || days === -1)
      ? ' ' + timeStr.toLowerCase().replace(/\s/g, '')
      : '';

  if (days === 0) return 'Today' + timeSuffix;
  if (days === 1) return 'Tomorrow' + timeSuffix;
  if (days === -1) return 'Yesterday' + timeSuffix;
  if (days > 0 && days < 7) {
    return d.toLocaleDateString([], { weekday: 'short' });
  }
  if (days < 0 && days > -7) {
    return 'Last ' + d.toLocaleDateString([], { weekday: 'short' });
  }
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: target.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
}
