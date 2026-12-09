// Hourly job: the evening reminder at each person's chosen hour, and budget alerts when
// spending passes 80% or 100% of a monthly limit. Texts are written here in both languages
// because the server has no access to the app's translation table.
import type {Budget, Category, Entry} from '../shared/types';
import {monthBudgetStatus} from '../shared/budget';
import type {Bindings} from './lib';
import {pushToUser, type PushMessage} from './push';

interface ReminderUser {id: string; book_id: string; reminder_hour: number | null; budget_alerts: number; tz_offset: number; lang: string; reminded_on: string | null; budget_notified: string | null; budget_checked: string | null; book_version: number}

const pad = (value: number) => String(value).padStart(2, '0');
/** Local date and hour for a UTC offset in minutes. */
export function localTime(time: number, offset: number) {
  const date = new Date(time + offset * 60_000);
  return {day: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`, hour: date.getUTCHours()};
}
const daysInMonth = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

function formatter(lang: string) {
  const en = lang === 'en';
  const number = new Intl.NumberFormat(en ? 'en-US' : 'vi-VN', {maximumFractionDigits: 0});
  return (value: number) => `${number.format(Math.round(value))}${en ? '₫' : 'đ'}`;
}

/** The evening message: what today looked like, or a nudge when nothing was written down. */
export function reminderMessage(lang: string, today: string, entries: Entry[], budgets: Budget[]): PushMessage {
  const en = lang === 'en';
  const money = formatter(lang);
  const todays = entries.filter(entry => entry.date === today);
  const spentToday = todays.filter(entry => entry.type === 'expense').reduce((sum, entry) => sum + entry.amount, 0);
  const month = today.slice(0, 7);
  const status = monthBudgetStatus(entries, budgets, month);
  const daysLeft = daysInMonth(month) - Number(today.slice(8)) + 1;
  let budgetLine = '';
  if (status.limit > 0) {
    const left = status.limit - status.spent;
    budgetLine = left < 0
      ? (en ? ` Over this month's budget by ${money(-left)}.` : ` Đã vượt ngân sách tháng ${money(-left)}.`)
      : (en ? ` ${money(left)} left for ${daysLeft} days.` : ` Còn ${money(left)} cho ${daysLeft} ngày.`);
  }
  if (!todays.length) {
    return {
      title: en ? 'Anything spent today?' : 'Hôm nay tiêu gì chưa?',
      body: (en ? 'Nothing recorded today yet. It only takes a few seconds.' : 'Hôm nay chưa ghi khoản nào. Ghi lại chỉ mất vài giây thôi.') + budgetLine,
      url: '/?add=1', tag: 'reminder',
    };
  }
  return {
    title: en ? 'Today in CashKeeper' : 'Hôm nay của bạn',
    body: (en ? `Spent ${money(spentToday)} across ${todays.length} entries.` : `Đã chi ${money(spentToday)} qua ${todays.length} khoản.`) + budgetLine,
    url: '/', tag: 'reminder',
  };
}

/** A budget alert when the monthly budget or a category limit reached a new level this month. */
export function budgetAlert(lang: string, month: string, entries: Entry[], budgets: Budget[], categories: Category[], notified: string | null): {message: PushMessage; mark: string} | null {
  const en = lang === 'en';
  const money = formatter(lang);
  const status = monthBudgetStatus(entries, budgets, month);
  const marks = new Map((notified ?? '').split(',').filter(item => item.startsWith(`${month}:`)).map(item => {
    const [, key, level] = item.split(':');
    return [key, Number(level)] as const;
  }));
  const candidates = [
    {key: 'total', name: en ? 'This month\'s budget' : 'Ngân sách tháng', ...status},
    ...status.categories.map(item => ({key: item.categoryId, name: categories.find(category => category.id === item.categoryId)?.name ?? '', ...item})),
  ].filter(item => item.level > (marks.get(item.key) ?? 0)).sort((a, b) => b.level - a.level);
  const top = candidates[0];
  if (!top) return null;
  for (const item of candidates) marks.set(item.key, item.level);
  const percent = Math.round(top.spent / top.limit * 100);
  const message: PushMessage = top.level === 2
    ? {
      title: en ? `${top.name}: over the limit` : `${top.name}: đã vượt hạn mức`,
      body: en ? `Spent ${money(top.spent)} of ${money(top.limit)} (${percent}%).` : `Đã chi ${money(top.spent)} / ${money(top.limit)} (${percent}%).`,
      url: '/?tab=budget', tag: `budget-${top.key}`,
    }
    : {
      title: en ? `${top.name}: ${percent}% used` : `${top.name}: đã dùng ${percent}%`,
      body: en ? `${money(top.limit - top.spent)} left of ${money(top.limit)}.` : `Còn ${money(top.limit - top.spent)} trên ${money(top.limit)}.`,
      url: '/?tab=budget', tag: `budget-${top.key}`,
    };
  return {message, mark: [...marks].map(([key, level]) => `${month}:${key}:${level}`).join(',')};
}

async function records<T>(env: Bindings, bookId: string, kind: string): Promise<T[]> {
  const {results} = await env.DB.prepare('SELECT data FROM records WHERE book_id = ? AND kind = ? AND data IS NOT NULL').bind(bookId, kind).all<{data: string}>();
  return results.map(row => JSON.parse(row.data) as T);
}
async function monthEntries(env: Bindings, bookId: string, month: string): Promise<Entry[]> {
  // Matches the records_entry_date index, so only this month's entries are read.
  const {results} = await env.DB.prepare(`SELECT data FROM records WHERE book_id = ? AND kind = 'entry'
    AND json_extract(data, '$.date') BETWEEN ? AND ?`).bind(bookId, `${month}-01`, `${month}-31`).all<{data: string}>();
  return results.map(row => JSON.parse(row.data) as Entry);
}

/** Runs every hour from the Cron Trigger. Returns how many notifications went out. */
export async function runReminders(env: Bindings, time: number): Promise<number> {
  const {results: users} = await env.DB.prepare(`SELECT users.id, book_id, reminder_hour, budget_alerts, tz_offset, lang, reminded_on,
      budget_notified, budget_checked, books.version AS book_version
    FROM users JOIN books ON books.id = users.book_id WHERE users.id IN (SELECT user_id FROM push_subscriptions)`).all<ReminderUser>();
  let sent = 0;
  for (const user of users) {
    try {
      const {day, hour} = localTime(time, user.tz_offset);
      const month = day.slice(0, 7);
      const wantsReminder = user.reminder_hour === hour && user.reminded_on !== day;
      // Budget alerts wait for daytime so nobody is woken up by one. A book that has not changed
      // since the last check this month cannot have crossed a new level, so it is skipped.
      const checked = `${month}:${user.book_version}`;
      const wantsBudget = !!user.budget_alerts && hour >= 8 && hour <= 22 && user.budget_checked !== checked;
      if (!wantsReminder && !wantsBudget) continue;
      const [entries, budgets] = await Promise.all([monthEntries(env, user.book_id, month), records<Budget>(env, user.book_id, 'budget')]);
      if (wantsReminder) {
        await env.DB.prepare('UPDATE users SET reminded_on = ? WHERE id = ?').bind(day, user.id).run();
        sent += await pushToUser(env, user.id, reminderMessage(user.lang, day, entries, budgets));
      }
      if (wantsBudget) {
        const categories = budgets.some(budget => budget.categoryId) ? await records<Category>(env, user.book_id, 'category') : [];
        const alert = budgets.length ? budgetAlert(user.lang, month, entries, budgets, categories, user.budget_notified) : null;
        await env.DB.prepare('UPDATE users SET budget_checked = ?, budget_notified = COALESCE(?, budget_notified) WHERE id = ?')
          .bind(checked, alert?.mark ?? null, user.id).run();
        if (alert) sent += await pushToUser(env, user.id, alert.message);
      }
    } catch (error) {
      console.error('reminder failed', user.id, error);
    }
  }
  return sent;
}
