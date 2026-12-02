export const MAX_AMOUNT = 999_999_999_999;

let numberLocale = 'vi-VN';
let suffix = 'đ';
let grouped = new Intl.NumberFormat(numberLocale, {maximumFractionDigits: 0});
let units = {billion: 'Tỷ', million: 'Tr', thousand: 'K'};

/** Switches number grouping and currency suffix: "1.250.000đ" (vi) or "1,250,000₫" (en). */
export function setMoneyLocale(lang: 'vi' | 'en') {
  numberLocale = lang === 'en' ? 'en-US' : 'vi-VN';
  suffix = lang === 'en' ? '₫' : 'đ';
  grouped = new Intl.NumberFormat(numberLocale, {maximumFractionDigits: 0});
  units = lang === 'en' ? {billion: 'B', million: 'M', thousand: 'K'} : {billion: 'Tỷ', million: 'Tr', thousand: 'K'};
}

/** Groups digits without a currency: 1250000 -> "1.250.000". */
export function formatNumber(value: number): string {
  return grouped.format(value);
}

/** 1250000 -> "1.250.000đ" */
export function money(amount: number, sign: '' | '+' | '-' | 'auto' = ''): string {
  const value = Math.round(amount || 0);
  const prefix = sign === 'auto' ? (value < 0 ? '−' : value > 0 ? '+' : '') : sign === '-' ? '−' : sign;
  return `${prefix}${grouped.format(sign === 'auto' || sign === '-' ? Math.abs(value) : value)}${suffix}`;
}

/** 1250000 -> "1,25Tr", 144000 -> "144K" */
export function compactMoney(amount: number): string {
  const value = Math.abs(amount);
  const sign = amount < 0 ? '−' : '';
  const fmt = (n: number) => new Intl.NumberFormat(numberLocale, {maximumFractionDigits: n >= 100 ? 0 : 1}).format(n);
  if (value >= 1e9) return `${sign}${fmt(value / 1e9)}${units.billion}`;
  if (value >= 1e6) return `${sign}${fmt(value / 1e6)}${units.million}`;
  if (value >= 1e3) return `${sign}${fmt(value / 1e3)}${units.thousand}`;
  return `${sign}${value}${suffix}`;
}

export function isAmount(value: unknown, allowZero = false): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= (allowZero ? 0 : 1) && value <= MAX_AMOUNT;
}

/** Parses "1.250.000", "1,250,000đ", "1250000" into an integer. Returns null when invalid. */
export function parseAmount(input: string): number | null {
  const clean = String(input ?? '').trim().replace(/[\s₫đ]|vnd/gi, '');
  if (!clean) return null;
  const digits = /^\d{1,3}([.,]\d{3})+$/.test(clean) ? clean.replace(/[.,]/g, '') : clean;
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) && value <= MAX_AMOUNT ? value : null;
}

/**
 * Reads an amount the way people type it in search: "65.000", "65,000", "65k", "1tr2" (1,200,000),
 * "1.5tr", "2m". `exact` is false for plain digits, which still match as part of an amount while typing.
 */
export function parseSearchAmount(input: string): {value: number; exact: boolean} | null {
  const text = String(input ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/đ|₫|vnd/g, '');
  if (!text) return null;
  let match = /^(\d+(?:[.,]\d+)?)(k|nghìn|nghin|ngàn|ngan)$/.exec(text);
  if (match) return {value: Math.round(Number(match[1].replace(',', '.')) * 1000), exact: true};
  match = /^(\d+(?:[.,]\d+)?)(tr|triệu|trieu|m)(\d{0,3})$/.exec(text);
  if (match) {
    const tail = match[3] ? Number(match[3]) / 10 ** match[3].length : 0;
    return {value: Math.round((Number(match[1].replace(',', '.')) + tail) * 1_000_000), exact: true};
  }
  if (/^\d{1,3}([.,]\d{3})+$/.test(text)) return {value: Number(text.replace(/[.,]/g, '')), exact: true};
  if (/^\d+$/.test(text) && text.length <= 12) return {value: Number(text), exact: false};
  return null;
}
