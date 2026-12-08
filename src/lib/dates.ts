import { COLLEGE_DAYS, type CollegeDay } from '@/types/wardrobe';

const PAD = (n: number): string => String(n).padStart(2, '0');

/**
 * Formats a Date into a local YYYY-MM-DD string without UTC timezone shifts.
 */
export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = PAD(date.getMonth() + 1);
  const day = PAD(date.getDate());
  return `${year}-${month}-${day}`;
}

/**
 * Parses a local YYYY-MM-DD key into a local midnight Date.
 */
export function parseLocalDateKey(dateKey: string): Date {
  const parts = dateKey.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  return new Date(year, month, day, 0, 0, 0, 0);
}

/**
 * Returns local Monday YYYY-MM-DD for any given Date (Sundays resolve to the previous Monday).
 */
export function getMondayOfWeek(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayOfWeek = d.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  d.setDate(d.getDate() + diffToMonday);
  return formatLocalDateKey(d);
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const d = parseLocalDateKey(dateKey);
  d.setDate(d.getDate() + days);
  return formatLocalDateKey(d);
}

export function getCollegeWeekDates(weekStartMondayKey: string): Array<{
  day: CollegeDay;
  dateKey: string;
}> {
  return COLLEGE_DAYS.map((day, idx) => ({
    day,
    dateKey: addDaysToDateKey(weekStartMondayKey, idx),
  }));
}

export function getTodayWeekdayPill(now: Date = new Date()): string {
  const labels = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
  return labels[now.getDay()] ?? 'MON';
}

export function formatWeekRangeLabel(weekStartMondayKey: string): string {
  const mon = parseLocalDateKey(weekStartMondayKey);
  const sat = parseLocalDateKey(addDaysToDateKey(weekStartMondayKey, 5));
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  return `${fmt.format(mon)} – ${fmt.format(sat)}`;
}

export function formatShortDateLabel(dateKey: string): string {
  const d = parseLocalDateKey(dateKey);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
}
