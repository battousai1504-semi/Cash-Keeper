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
