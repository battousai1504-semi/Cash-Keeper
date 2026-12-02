import {EN} from './i18n-en';
import {setMoneyLocale} from '../shared/money';
import {DEFAULT_CATEGORIES, DEFAULT_WALLETS} from '../shared/defaults';
import type {Category, Wallet} from '../shared/types';

export type Lang = 'vi' | 'en';
const KEY = 'cashkeeper-lang';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'vi' || saved === 'en') return saved;
  } catch { /* storage unavailable */ }
  return 'vi';
}

/** Language chosen on this device. Changing it reloads the app, so it never changes while running. */
export const lang: Lang = initial();
export const locale = lang === 'en' ? 'en-US' : 'vi-VN';
setMoneyLocale(lang);
document.documentElement.lang = lang;

export function setLang(next: Lang) {
  localStorage.setItem(KEY, next);
  location.reload();
}

/**
 * Translates a Vietnamese source string. The Vietnamese text is the key, so the Vietnamese UI needs no table.
 * `{name}` placeholders are filled from `vars`.
 */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = lang === 'en' ? EN[text] ?? text : text;
  if (vars) out = out.replace(/\{(\w+)\}/g, (match: string, name: string) => name in vars ? String(vars[name]) : match);
  return out;
}

const CATEGORY_EN: Record<string, string> = {
  'cat-food': 'Food', 'cat-coffee': 'Coffee', 'cat-market': 'Groceries', 'cat-transport': 'Transport', 'cat-shopping': 'Shopping',
  'cat-bill': 'Bills', 'cat-home': 'Home', 'cat-health': 'Health', 'cat-fun': 'Entertainment', 'cat-kids': 'Kids', 'cat-gift': 'Gifts',
  'cat-other': 'Other', 'cat-salary': 'Salary', 'cat-bonus': 'Bonus', 'cat-other-income': 'Other income',
};
const WALLET_EN: Record<string, string> = {'wallet-cash': 'Cash', 'wallet-bank': 'Bank'};
const DEFAULT_NAMES = new Map<string, string>([...DEFAULT_CATEGORIES, ...DEFAULT_WALLETS].map(item => [item.id, item.name]));

/** Shows built-in categories and wallets in English while the user has not renamed them. */
export function localize<T extends Category | Wallet>(item: T): T {
  if (lang !== 'en' || DEFAULT_NAMES.get(item.id) !== item.name) return item;
  const name = CATEGORY_EN[item.id] ?? WALLET_EN[item.id];
  return name ? {...item, name} : item;
}

/** Picks rich content (JSX with bold words) for the current language. */
export function pick<T>(vi: T, en: T): T {
  return lang === 'en' ? en : vi;
}
