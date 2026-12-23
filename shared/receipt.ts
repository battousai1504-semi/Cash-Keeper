// Extracts amount, date, time and note from text read off a receipt or a bank transfer screenshot.
// The text can come from iOS Live Text (Shortcuts "Extract Text from Image") or from Tesseract.
import {dateKey} from './dates';

export interface ReceiptResult {
  amount: number | null;
  date: string;
  time: string;
  note: string;
  text: string;
}

const AMOUNT_LABELS: [RegExp, number][] = [
  [/\b(?:tong\s+(?:cong|thanh\s+toan|hoa\s+don|tien)|thanh\s+tien|(?:so\s+)?tien\s+(?:da\s+)?(?:chuyen|thanh\s+toan)|so\s+tien\s+giao\s+dich|ban\s+da\s+thanh\s+toan|paid\s+by)\b/, 100],
  [/\b(?:grand\s+total|total\s+(?:amount|paid|payment)|amount\s+(?:paid|sent|transferred)|transaction\s+amount|tai\s+khoan\s+(?:ghi\s+no|ghi\s+co))\b/, 98],
  [/\b(?:so\s+tien|can\s+thanh\s+toan|khach\s+phai\s+tra|tong\s+gia\s+tri|gia\s+tri\s+giao\s+dich|so\s+tien\s+nhan)\b/, 90],
  [/\b(?:amount|total|payment\s+amount)\b|^\s*(?:\d+\s+)?tong(?=\s+\d)/, 85],
];
const AMOUNT_EXCLUSIONS = /\b(?:so\s+du|balance|ma\s+(?:(?:giao\s+)?dich|tham\s+chieu|xac\s+thuc|hoa\s+don|don\s+hang|qr)|reference|ref\s*\.|txn\s+id|transaction\s+(?:id|code|no)|trace\s+no|so\s+tai\s+khoan|tai\s+khoan\s+(?:nguon|nhan|gui|thu\s+huong)|account\s+(?:number|no)|stk|phi(?:\s+giao\s+dich)?|fees?|thue|vat|giam\s+gia|gia\s+(?:giam|goc)|uu\s+dai|voucher|hoan\s+xu|discount|tam\s+tinh|sub\s*total|tien\s+thua|tien\s+khach\s+dua|cash\s+(?:tendered|received)|change\s+due)\b|^\s*tien\s+mat\b/;
const NOTE_LABEL = /^\s*(?:noi\s+dung(?:\s+(?:chuyen\s+(?:khoan|tien)|giao\s+dich|thanh\s+toan))?|loi\s+nhan|dien\s+giai|ghi\s+chu|transaction\s+(?:details|description)|description|remark|message|memo)\b/;
const DATE_LABEL = /\b(?:ngay\s*(?:gio\s*)?(?:giao\s+dich|thanh\s+toan|lap|chuyen|thuc\s+hien)|thoi\s+gian|(?:transaction|payment)\s+(?:date|time)|date\s*(?:and|&)\s*time)\b/;
const BANK_CONTEXT = /\b(?:chuyen\s+(?:khoan|tien)|ngan\s+hang|napas|bank(?:ing)?|giao\s+dich|tai\s+khoan|transfer)\b/;
const CURRENCY = /(?:\b(?:vnd|vnđ|dong|đong|đồng)\b|[₫đĐ])/iu;
const AMOUNT_TOKEN = /\d{1,3}(?:[., '’]\d{3})+(?:[.,]\d{2})?(?![\d/.,-])|\d{1,12}(?:[.,]\d{2})?(?![\d/.,-])/g;

export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
}

interface Token { value: number; currency: boolean; grouped: boolean; at: number }

function amountTokens(rawLine: string): Token[] {
  const line = rawLine.replace(/[   ]/g, ' ');
  return [...line.matchAll(AMOUNT_TOKEN)].flatMap(match => {
    const token = match[0];
    const index = match.index ?? 0;
    const normalized = token.replace(/[.,]\d{2}$/, '').replace(/[., '’]/g, '');
    const value = Number(normalized);
    if (!Number.isSafeInteger(value) || value <= 0 || value > 999_999_999_999) return [];
    const before = line.slice(0, index);
    const after = line.slice(index + token.length);
    const prefixed = /(?:\b(?:vnd|vnđ|đồng)|[₫đĐ])\s*[+−-]?\s*$/iu.test(before);
    if (/(?:[\p{L}\d/.,]|\d-)$/u.test(before) && !prefixed) return [];
    const currency = /^\s*(?:vnd\b|vnđ\b|đồng\b|[₫đĐ])/iu.test(after) || prefixed;
    return [{value, currency, grouped: /[., '’]\d{3}/.test(token), at: index}];
  });
}

function extractAmount(lines: string[]): number | null {
  const candidates: {value: number; score: number}[] = [];
  const add = (tokens: Token[], score: number) => {
    for (const token of tokens) candidates.push({value: token.value, score: score + (token.currency ? 12 : 0) + (token.grouped ? 4 : 0)});
  };
  for (const [index, line] of lines.entries()) {
    const lower = fold(line);
    if (NOTE_LABEL.test(lower)) continue;
    const exclusion = AMOUNT_EXCLUSIONS.exec(lower);
    for (const [label, score] of AMOUNT_LABELS) {
      const match = label.exec(lower);
      if (!match || (exclusion && exclusion.index <= match.index)) continue;
      const end = match.index + match[0].length;
      const valueArea = exclusion ? line.slice(0, exclusion.index) : line;
      let tokens = amountTokens(valueArea).filter(token => token.at >= end);
      if (!tokens.length && lines[index + 1]) {
        // A stacked field may put its value directly below the label.
        const nextLine = lines[index + 1];
        if (/^\s*[+:−-]?\s*(?:vnd|vnđ|đ|₫)?\s*\d/iu.test(nextLine) && !AMOUNT_EXCLUSIONS.test(fold(nextLine))) {
          tokens = amountTokens(nextLine);
        }
      }
      add(tokens, score);
      break;
    }
    if (exclusion) continue;
    // A headline amount whose small raised "đ" was read as another character: "-9.000s", "19.0004".
    const headline = /^\s*[+−-]?\s*(\d{1,3}(?:[.,]\d{3})+)\s?[^\s\d.,%]?\s*$/u.exec(line) ?? /^\s*[+−-]?\s*(\d{1,3}(?:[.,]\d{3})+)\d$/.exec(line);
    // The value under a "Số dư" label, but not under the "Biến động số dư" heading of a bank alert.
    const isBalance = /^\s*(?:so\s+du|(?:(?:available|current)\s+)?balance)\b/.test(fold(lines[index - 1] ?? '')) && !amountTokens(lines[index - 1]).length;
    if (isBalance) continue;
    if (headline) candidates.push({value: Number(headline[1].replace(/[.,]/g, '')), score: 45});
    const tokens = amountTokens(line);
    add(tokens.filter(token => token.currency), 40);
    if (tokens.length === 1 && /^\s*[+:−-]?\s*\d[\d., '’]*\s*$/.test(line)) add(tokens.filter(token => token.grouped), 20);
  }
  candidates.sort((a, b) => b.score - a.score || b.value - a.value);
  return candidates[0]?.value ?? null;
}

function validDate(year: string, month: string, day: string): string {
  const y = Number(year), m = Number(month), d = Number(day);
  if (y < 1970 || y > 2199 || m < 1 || m > 12 || d < 1) return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() + 1 !== m) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function dateIn(line: string): string {
  const iso = /\b(\d{4})[/.\-](\d{1,2})[/.\-](\d{1,2})(?=\b|T\d)/.exec(line);
  if (iso) {
    const date = validDate(iso[1], iso[2], iso[3]);
    if (date) return date;
  }
  // Try every candidate: in "10:23 - 14/12/2026" the first match starts at the minutes.
  for (const pattern of [/(?:^|[^\d:])(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})\b/g, /\b(\d{1,2})\s+th[a-z]{0,3}\.?\s*(\d{1,2})\s*,?\s+(?:nam\s+)?(\d{4})\b/g]) {
    for (const [, day, month, year] of fold(line).matchAll(pattern)) {
      const date = validDate(year.length === 2 ? `20${year}` : year, month, day);
      if (date) return date;
    }
  }
  return '';
}

function timeIn(line: string): string {
  const match = /(?:\b|\dT)([01]?\d|2[0-3])\s*[:h]\s*([0-5]\d)(?:\s*:\s*[0-5]\d)?(?:\s*(AM|PM)\b|\b)/i.exec(line);
  if (!match) return '';
  const [, hour, minute, period] = match;
  const hours = period ? Number(hour) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0) : Number(hour);
  return `${String(hours).padStart(2, '0')}:${minute}`;
}

function extractDateTime(lines: string[]) {
  const entries = lines.map((line, index) => ({
    index,
    date: dateIn(line),
    time: timeIn(line),
    preferred: DATE_LABEL.test(fold(line)) || (index > 0 && DATE_LABEL.test(fold(lines[index - 1]))),
  }));
  const entry = entries.find(item => item.date && item.preferred) ?? entries.find(item => item.date);
  const nearbyTime = entry && (entry.time || entries[entry.index + 1]?.time || entries[entry.index - 1]?.time);
  return {
    date: entry?.date || '',
    time: nearbyTime || entries.find(item => item.preferred && item.time)?.time || '',
  };
}

function extractNote(lines: string[]): string {
  for (const [index, line] of lines.entries()) {
    const label = NOTE_LABEL.exec(fold(line));
    if (!label) continue;
    const inline = line.slice(label[0].length).replace(/^\s*[:|;–—-]?\s*/, '').trim();
    if (inline && inline !== '-') return inline;
    const following = lines[index + 1];
    if (following && !AMOUNT_EXCLUSIONS.test(fold(following)) && !DATE_LABEL.test(fold(following))
      && !AMOUNT_LABELS.some(([pattern]) => pattern.test(fold(following)))) {
      return following;
    }
  }
  if (lines.some(line => BANK_CONTEXT.test(fold(line)))) return '';
  return lines.slice(0, 5).find(line =>
    /^[\p{L}\p{N}][\p{L}\p{N} &.'’_-]{2,55}$/u.test(line)
    && /\p{L}/u.test(line) && !dateIn(line) && !CURRENCY.test(fold(line))
    && !/\b(?:hoa\s+don|bien\s+lai|receipt|invoice|payment|phieu|tel|hotline|dia\s+chi|tax|thue)\b/.test(fold(line))) || '';
}

export function parseReceipt(text: string): ReceiptResult {
  const clean = String(text ?? '').normalize('NFC').replace(/\r\n?/g, '\n').trim().slice(0, 20000);
  const lines = clean.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
  return {amount: extractAmount(lines), ...extractDateTime(lines), note: extractNote(lines).slice(0, 200), text: clean};
}

// Keyword hints for picking a category from the transfer note or merchant name.
const HINTS: [RegExp, string[]][] = [
  [/\b(?:cafe|ca\s*phe|coffee|highlands|starbucks|phuc\s+long|tra\s+sua|milk\s*tea|katinat|cong\s+caphe)\b/, ['cà phê', 'coffee', 'đồ uống']],
  [/\b(?:an|com|pho|bun|banh|lau|nuong|nha\s+hang|quan|food|grabfood|shopeefood|baemin|kfc|lotteria|pizza|bep)\b/, ['ăn uống', 'food']],
  [/\b(?:grab|be|xanh\s*sm|gojek|taxi|xang|petrolimex|gui\s+xe|parking|ve\s+xe|vetc|epass)\b/, ['di chuyển', 'transport']],
  [/\b(?:dien|evn|nuoc|internet|wifi|fpt|viettel|vnpt|cuoc|hoa\s+don|bill)\b/, ['hóa đơn', 'bill']],
  [/\b(?:shopee|lazada|tiki|tiktok\s+shop|sieu\s+thi|winmart|coopmart|bach\s+hoa|mua)\b/, ['mua sắm', 'shopping']],
  [/\b(?:thuoc|benh\s+vien|phong\s+kham|nha\s+thuoc|pharmacity|long\s+chau|gym)\b/, ['sức khỏe', 'health']],
  [/\b(?:luong|salary)\b/, ['lương', 'salary']],
];
export function suggestCategoryName(text: string): string[] {
  const folded = fold(text);
  return HINTS.filter(([pattern]) => pattern.test(folded)).flatMap(([, names]) => names);
}

/** A recent transaction or pending screenshot, as the quick-scan page sees it. */
export interface RecentItem {kind: 'entry' | 'inbox'; amount?: number | null; date?: string; time?: string; note?: string; categoryId?: string; createdAt: number}

/**
 * The transaction a new screenshot most likely repeats: same amount, and the same day
 * or saved within three hours of it (running the shortcut twice, or typing it in by hand first).
 */
export function findDuplicate(items: RecentItem[], amount: number, date: string, createdAt: number): RecentItem | undefined {
  if (!amount) return undefined;
  return items
    .filter(item => item.amount === amount && ((item.date || dateKey(new Date(item.createdAt))) === date || Math.abs(item.createdAt - createdAt) < 3 * 3600_000))
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}
