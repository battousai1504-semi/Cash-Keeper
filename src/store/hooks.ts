import {createContext, useContext, useSyncExternalStore} from 'react';
import type {Budget, Category, Entry, EntryType, Wallet} from '../../shared/types';
import {money, parseSearchAmount} from '../../shared/money';
import {t} from '../i18n';
import type {Store} from './store';

export const StoreContext = createContext<Store | null>(null);

/** Returns the store and re-renders whenever any record changes. */
export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('Store missing');
  useSyncExternalStore(store.subscribe, store.getRevision);
  return store;
}

export interface EntryFilter {
  month?: string;
  year?: string;
  day?: string;
  from?: string;
  to?: string;
  walletId?: string;
  type?: EntryType;
  categoryId?: string;
  search?: string;
}

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

export function sortEntries(entries: Entry[]): Entry[] {
  return entries.sort((a, b) => b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || b.createdAt - a.createdAt);
}

export function filterEntries(store: Store, filter: EntryFilter = {}): Entry[] {
  const term = filter.search ? fold(filter.search.trim()) : '';
  const searchAmount = filter.search ? parseSearchAmount(filter.search) : null;
  const matchesAmount = (amount: number) => !!searchAmount &&
    (searchAmount.exact ? amount === searchAmount.value : String(amount).includes(String(searchAmount.value)));
  const categories = store.data.category;
  const result = store.list('entry').filter(entry =>
    (!filter.month || entry.date.startsWith(filter.month)) &&
    (!filter.year || entry.date.startsWith(filter.year)) &&
    (!filter.day || entry.date === filter.day) &&
    (!filter.from || entry.date >= filter.from) &&
    (!filter.to || entry.date <= filter.to) &&
    (!filter.walletId || entry.walletId === filter.walletId) &&
    (!filter.type || entry.type === filter.type) &&
    (!filter.categoryId || entry.categoryId === filter.categoryId) &&
    (!term || matchesAmount(entry.amount) ||
      fold(`${entry.note} ${categories.get(entry.categoryId)?.name ?? ''} ${entry.date.split('-').reverse().join('/')}`).includes(term)));
  return sortEntries(result);
}

export function totals(entries: Entry[]) {
  let income = 0, expense = 0;
  for (const entry of entries) {
    if (entry.type === 'income') income += entry.amount;
    else expense += entry.amount;
  }
  return {income, expense, balance: income - expense};
}

export function sortedWallets(store: Store): Wallet[] {
  return [...store.list('wallet')].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'vi'));
}
export function defaultWallet(store: Store): Wallet | undefined {
  const wallets = sortedWallets(store);
  return wallets.find(wallet => wallet.isDefault) ?? wallets[0];
}
export function sortedCategories(store: Store, type?: EntryType): Category[] {
  return store.list('category').filter(category => !type || category.type === type)
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name, 'vi'));
}

export function walletBalance(store: Store, walletId: string): number {
  const wallet = store.get('wallet', walletId);
  let balance = wallet?.opening ?? 0;
  for (const entry of store.list('entry')) {
    if (entry.walletId === walletId) balance += entry.type === 'income' ? entry.amount : -entry.amount;
  }
  for (const transfer of store.list('transfer')) {
    if (transfer.to === walletId) balance += transfer.amount;
    if (transfer.from === walletId) balance -= transfer.amount;
  }
  return balance;
}

/** The budget in force for a month: the latest one set on or before that month. */
export function budgetFor(store: Store, month: string, categoryId = ''): Budget | undefined {
  return store.list('budget').filter(budget => budget.categoryId === categoryId && budget.month <= month)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
}
export function categoryBudgets(store: Store, month: string): Budget[] {
  const ids = new Set(store.list('budget').filter(budget => budget.categoryId).map(budget => budget.categoryId));
  return [...ids].map(id => budgetFor(store, month, id)).filter((budget): budget is Budget => !!budget && budget.amount > 0);
}

/** Random id. Falls back to getRandomValues when randomUUID is unavailable (plain-http LAN testing). */
export const uid = (): string => typeof crypto.randomUUID === 'function' ? crypto.randomUUID()
  : [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');

/**
 * Categories of one type, most likely first: recently used ones lead, and use around the same
 * time of day counts double (coffee in the morning, lunch at noon). Ties keep the user's order.
 */
export function rankCategories(store: Store, type: EntryType, at = new Date()): Category[] {
  const hour = at.getHours();
  const score = new Map<string, number>();
  const recent = store.list('entry').filter(entry => entry.type === type && !entry.recurringId)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 60);
  recent.forEach((entry, index) => {
    const entryHour = entry.time ? Number(entry.time.slice(0, 2)) : new Date(entry.createdAt).getHours();
    const gap = Math.abs(entryHour - hour);
    const nearby = Math.min(gap, 24 - gap) <= 2 ? 2 : 1;
    score.set(entry.categoryId, (score.get(entry.categoryId) ?? 0) + nearby / (1 + index * 0.15));
  });
  return sortedCategories(store, type).sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0));
}

/** Tracks the browser's online state. */
export function useOnline(): boolean {
  return useSyncExternalStore(onOnlineChange, () => navigator.onLine);
}
function onOnlineChange(listener: () => void) {
  addEventListener('online', listener);
  addEventListener('offline', listener);
  return () => { removeEventListener('online', listener); removeEventListener('offline', listener); };
}

const level = (spent: number, limit: number) => spent >= limit ? 2 : spent >= limit * 0.8 ? 1 : 0;

/**
 * After an expense is saved: a warning when it pushed the monthly budget or its category limit
 * past 80% or 100%. `before` is the entry as it was before editing, if any. The store already holds the new entry.
 */
export function budgetWarning(store: Store, entry: Entry, before?: Entry | null): string | null {
  if (entry.type !== 'expense') return null;
  const month = entry.date.slice(0, 7);
  const expenses = store.list('entry').filter(item => item.type === 'expense' && item.date.startsWith(month));
  const counted = (item?: Entry | null, categoryId?: string) => item && item.type === 'expense' && item.date.startsWith(month)
    && (!categoryId || item.categoryId === categoryId) ? item.amount : 0;
  const check = (categoryId: string) => {
    const limit = budgetFor(store, month, categoryId)?.amount ?? 0;
    if (limit <= 0) return null;
    const after = expenses.reduce((sum, item) => sum + (!categoryId || item.categoryId === categoryId ? item.amount : 0), 0);
    const previous = after - counted(entry, categoryId) + counted(before, categoryId);
    const now = level(after, limit);
    return now > level(previous, limit) ? {level: now, after, limit, percent: Math.round(after / limit * 100)} : null;
  };
  const category = check(entry.categoryId);
  const total = check('');
  const name = store.get('category', entry.categoryId)?.name ?? '';
  if (category?.level === 2) return t('{name} vượt hạn mức {amount}', {name, amount: money(category.after - category.limit)});
  if (total?.level === 2) return t('Vượt ngân sách tháng {amount}', {amount: money(total.after - total.limit)});
  if (category) return t('{name} đã dùng {n}% hạn mức', {name, n: category.percent});
  if (total) return t('Đã dùng {n}% ngân sách tháng', {n: total.percent});
  return null;
}

const DEFAULT_QUICK: Record<EntryType, number[]> = {
  expense: [20000, 50000, 100000, 200000, 500000],
  income: [500000, 1000000, 2000000, 5000000, 10000000],
};

/**
 * Amounts for the keypad's quick row: the ones this person types most often in the last four
 * months, favouring the chosen category, topped up with round defaults. Sorted small to large.
 */
export function quickAmounts(store: Store, type: EntryType, categoryId: string, count = 5): number[] {
  const since = Date.now() - 120 * 86400_000;
  const stats = new Map<number, {uses: number; score: number}>();
  for (const entry of store.list('entry')) {
    if (entry.type !== type || entry.recurringId || entry.createdAt < since || entry.amount < 1000) continue;
    const item = stats.get(entry.amount) ?? {uses: 0, score: 0};
    item.uses++;
    item.score += (entry.categoryId === categoryId ? 3 : 1) + entry.createdAt / 1e15;
    stats.set(entry.amount, item);
  }
  // An amount needs to come up at least twice to earn a slot.
  const mine = [...stats].filter(([, item]) => item.uses >= 2).sort((a, b) => b[1].score - a[1].score).slice(0, count).map(([amount]) => amount);
  const fill = DEFAULT_QUICK[type].filter(amount => !mine.includes(amount));
  return [...mine, ...fill].slice(0, count).sort((a, b) => a - b);
}
