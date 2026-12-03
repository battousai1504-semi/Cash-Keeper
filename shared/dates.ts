const pad = (value: number) => String(value).padStart(2, '0');

export function dateKey(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function timeKey(date = new Date()): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
export function asDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
}
export function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(asDate(value)) === value;
}
export function isMonthKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}
export function isTimeKey(value: unknown): value is string {
  return typeof value === 'string' && (value === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
}
export function shiftDay(key: string, diff: number): string {
  const date = asDate(key);
  date.setDate(date.getDate() + diff);
  return dateKey(date);
}
export function shiftMonth(month: string, diff: number): string {
  const date = asDate(month + '-01');
  date.setMonth(date.getMonth() + diff);
  return dateKey(date).slice(0, 7);
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
/** Monday-based week start. */
export function weekStart(key: string): string {
  return shiftDay(key, -((asDate(key).getDay() + 6) % 7));
}

/**
 * Days in a row with at least one transaction. The current run still counts while today is
 * empty (it ends only when a whole day is skipped). Returns the current and the longest run.
 */
export function streak(days: Iterable<string>, today: string): {current: number; best: number; today: boolean} {
  const set = new Set(days);
  const sorted = [...set].sort();
  let best = 0, run = 0, previous = '';
  for (const day of sorted) {
    run = previous && shiftDay(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  let current = 0;
  let cursor = set.has(today) ? today : shiftDay(today, -1);
  while (set.has(cursor)) {
    current++;
    cursor = shiftDay(cursor, -1);
  }
  return {current, best, today: set.has(today)};
}
