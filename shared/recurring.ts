import {asDate, dateKey, isDateKey} from './dates';
import type {Cadence, Entry, Recurring} from './types';

export const CADENCES: Record<Cadence, string> = {daily: 'Hằng ngày', weekly: 'Hằng tuần', monthly: 'Hằng tháng', yearly: 'Hằng năm'};

/** Next occurrence after `date`. Monthly and yearly rules keep the start day, clamped to the month length. */
export function nextOccurrence(date: string, cadence: Cadence, anchorDate: string): string {
  const current = asDate(date);
  if (cadence === 'daily' || cadence === 'weekly') {
    current.setDate(current.getDate() + (cadence === 'weekly' ? 7 : 1));
    return dateKey(current);
  }
  const anchor = asDate(anchorDate);
  const year = current.getFullYear() + (cadence === 'yearly' ? 1 : 0);
  const month = cadence === 'yearly' ? anchor.getMonth() : current.getMonth() + 1;
  const last = new Date(year, month + 1, 0).getDate();
  return dateKey(new Date(year, month, Math.min(anchor.getDate(), last), 12));
}

export function recurringEntryId(ruleId: string, date: string): string {
  return `rec-${ruleId}-${date}`.slice(0, 80);
}

/**
 * Generates due entries for active rules up to `through`. Entry ids are deterministic, so two devices
 * catching up at the same time write the same records instead of duplicates.
 */
export function dueRecurring(rules: Recurring[], through = dateKey(), limit = 400): {entries: Entry[]; rules: Recurring[]} {
  const entries: Entry[] = [];
  const changed: Recurring[] = [];
  for (const rule of rules) {
    if (!rule.active || !isDateKey(rule.nextDate) || rule.nextDate > through) continue;
    const updated = {...rule};
    let guard = 0;
    while (updated.nextDate <= through && guard++ < limit) {
      entries.push({
        id: recurringEntryId(rule.id, updated.nextDate), type: rule.type, amount: rule.amount, categoryId: rule.categoryId,
        walletId: rule.walletId, date: updated.nextDate, time: '', note: rule.name, createdAt: Date.now(), recurringId: rule.id,
      });
      updated.nextDate = nextOccurrence(updated.nextDate, rule.cadence, rule.startDate);
    }
    changed.push(updated);
  }
  return {entries, rules: changed};
}
