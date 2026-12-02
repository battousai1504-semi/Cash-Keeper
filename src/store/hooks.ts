import {createContext, useContext, useSyncExternalStore} from 'react';
import type {Budget, Category, Entry, EntryType, Wallet} from '../../shared/types';
import {parseSearchAmount} from '../../shared/money';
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
