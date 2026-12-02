import {isAmount} from './money';
import {isDateKey, isMonthKey, isTimeKey} from './dates';
import {KINDS, type Kind} from './types';

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max: number, required = false) =>
  typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
const optionalId = (value: unknown) => value === undefined || value === '' || (typeof value === 'string' && ID_PATTERN.test(value));
const id = (value: unknown) => typeof value === 'string' && ID_PATTERN.test(value);
const type = (value: unknown) => value === 'expense' || value === 'income';
const signedAmount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 999_999_999_999;
const optionalDate = (value: unknown) => value === '' || isDateKey(value);
const movement = (value: unknown) => isObj(value) && id(value.id) && isAmount(value.amount) && isDateKey(value.date) && text(value.note, 200);
const list = (value: unknown, max: number, check: (item: unknown) => boolean) => Array.isArray(value) && value.length <= max && value.every(check);
const timestamp = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

const validators: Record<Kind, (data: Obj) => boolean> = {
  wallet: d => text(d.name, 60, true) && text(d.icon, 30) && COLOR.test(String(d.color)) && signedAmount(d.opening) &&
    (d.isDefault === undefined || typeof d.isDefault === 'boolean'),
  category: d => text(d.name, 40, true) && type(d.type) && text(d.emoji, 16) && COLOR.test(String(d.color)) && optionalId(d.stickerPhotoId),
  entry: d => type(d.type) && isAmount(d.amount) && id(d.categoryId) && id(d.walletId) && isDateKey(d.date) && isTimeKey(d.time) &&
    text(d.note, 300) && optionalId(d.photoId) && timestamp(d.createdAt) && optionalId(d.recurringId),
  transfer: d => id(d.from) && id(d.to) && d.from !== d.to && isAmount(d.amount) && isDateKey(d.date) && isTimeKey(d.time) &&
    text(d.note, 300) && timestamp(d.createdAt),
  budget: d => isMonthKey(d.month) && (d.categoryId === '' || id(d.categoryId)) && isAmount(d.amount),
  saving: d => text(d.name, 80, true) && text(d.emoji, 16) && isAmount(d.target) && optionalDate(d.due) && list(d.deposits, 2000, movement),
  debt: d => text(d.name, 80, true) && (d.direction === 'lent' || d.direction === 'borrowed') && isAmount(d.amount) &&
    isDateKey(d.date) && optionalDate(d.due) && text(d.note, 300) && list(d.payments, 2000, movement),
  recurring: d => text(d.name, 80, true) && type(d.type) && isAmount(d.amount) && id(d.categoryId) && id(d.walletId) &&
    ['daily', 'weekly', 'monthly', 'yearly'].includes(String(d.cadence)) && isDateKey(d.startDate) && isDateKey(d.nextDate) &&
    typeof d.active === 'boolean',
  investment: d => text(d.name, 80, true) && ['stock', 'gold', 'crypto', 'other'].includes(String(d.asset)) &&
    typeof d.quantity === 'number' && Number.isFinite(d.quantity) && d.quantity > 0 && d.quantity <= 1e12 &&
    isAmount(d.cost, true) && isAmount(d.price, true),
  inbox: d => text(d.text, 20000) && (d.amount === null || isAmount(d.amount)) && optionalDate(d.date) && isTimeKey(d.time) &&
    text(d.note, 300) && optionalId(d.photoId) && timestamp(d.createdAt),
};

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && (KINDS as string[]).includes(value);
}

/** Returns true when `data` is a well-formed record of `kind` whose id matches. */
export function validRecord(kind: Kind, recordId: string, data: unknown): boolean {
  if (!isObj(data) || data.id !== recordId || !ID_PATTERN.test(recordId)) return false;
  try {
    return validators[kind](data);
  } catch {
    return false;
  }
}
