import {asDate, dateKey, shiftDay} from '../../shared/dates';
import {lang, t} from '../i18n';

const en = lang === 'en';
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Monday-first short weekday names. */
export const WEEKDAYS = en ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const WEEKDAYS_STRIP = en ? ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] : ['TH 2', 'TH 3', 'TH 4', 'TH 5', 'TH 6', 'TH 7', 'CN'];

/** "Tháng 11, 2026" / "November 2026" */
export function monthLabel(month: string): string {
  const m = Number(month.slice(5));
  return en ? `${MONTHS_LONG_EN[m - 1]} ${month.slice(0, 4)}` : `Tháng ${m}, ${month.slice(0, 4)}`;
}
/** "28 Th11 2026" / "28 Nov 2026" */
export function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return en ? `${d} ${MONTHS_EN[m - 1]} ${y}` : `${d} Th${m} ${y}`;
}
/** "Hôm nay", "Hôm qua", "Thứ hai, 24/11" / "Today", "Yesterday", "Monday, Nov 24" */
export function longDayLabel(key: string, today = dateKey()): string {
  if (key === today) return t('Hôm nay');
  if (key === shiftDay(today, -1)) return t('Hôm qua');
  const date = asDate(key);
  const sameYear = key.slice(0, 4) === today.slice(0, 4);
  if (en) {
    const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()];
    return `${weekday}, ${MONTHS_EN[date.getMonth()]} ${date.getDate()}${sameYear ? '' : `, ${date.getFullYear()}`}`;
  }
  const weekday = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'][date.getDay()];
  return `${weekday}, ${date.getDate()}/${date.getMonth() + 1}` + (sameYear ? '' : `/${date.getFullYear()}`);
}
/** "22 - 28 thg 11, 2026" / "Nov 22 – 28, 2026" */
export function weekRangeLabel(start: string, end: string): string {
  const a = asDate(start), b = asDate(end);
  return en ? `${MONTHS_EN[a.getMonth()]} ${a.getDate()} – ${a.getMonth() === b.getMonth() ? '' : MONTHS_EN[b.getMonth()] + ' '}${b.getDate()}, ${b.getFullYear()}`
    : `${a.getDate()} - ${b.getDate()} thg ${b.getMonth() + 1}, ${b.getFullYear()}`;
}
/** Short month for charts: "T11" / "Nov" */
export function shortMonth(month: string): string {
  const m = Number(month.slice(5));
  return en ? MONTHS_EN[m - 1] : `T${m}`;
}
export function shortDate(key: string): string {
  return asDate(key).toLocaleDateString(en ? 'en-US' : 'vi-VN');
}
export function timeOfDay(time: number): string {
  return new Date(time).toLocaleTimeString(en ? 'en-US' : 'vi-VN', {hour: '2-digit', minute: '2-digit'});
}
export function dateTime(time: number): string {
  return new Date(time).toLocaleString(en ? 'en-US' : 'vi-VN');
}
