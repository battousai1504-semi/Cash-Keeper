import {describe, expect, it} from 'vitest';
import {findDuplicate, parseReceipt, suggestCategoryName} from '../shared/receipt';
import {compactMoney, money, parseAmount} from '../shared/money';
import {dueRecurring, nextOccurrence} from '../shared/recurring';
import {previousPeriod, streak} from '../shared/dates';
import {categoryForNote, noteHistory, suggestNotes} from '../shared/notes';
import type {Entry} from '../shared/types';
import type {Recurring} from '../shared/types';

describe('receipt parser', () => {
  it('reads Vietnamese bank transfer screenshots', () => {
    const result = parseReceipt(`Chuyển tiền thành công
-1.250.000 VND
Số dư khả dụng 12.000.000 VND
Nội dung chuyển khoản
NGUYEN VAN A chuyen tien dien thang 11
Thời gian giao dịch
21/11/2026 19:42:05
Mã giao dịch FT2632512345`);
    expect(result).toMatchObject({amount: 1250000, date: '2026-11-21', time: '19:42', note: 'NGUYEN VAN A chuyen tien dien thang 11'});
  });

  it('reads English bank receipts and shop receipts', () => {
    expect(parseReceipt('Successfully transfer\nto TRAN THI B\nVND 70,000\nMessage: an trua\n03/01/2026 20:42').amount).toBe(70000);
    const shop = parseReceipt('HIGHLANDS COFFEE\nTạm tính 59.000\nGiảm giá 10.000\nTổng cộng: 49.000đ\nNgày 05-12-2025 08:10');
    expect(shop).toMatchObject({amount: 49000, date: '2025-12-05', time: '08:10', note: 'HIGHLANDS COFFEE'});
  });

  it('suggests categories from keywords', () => {
    expect(suggestCategoryName('Thanh toan GrabFood')).toContain('ăn uống');
    expect(suggestCategoryName('Highlands Coffee')).toContain('cà phê');
  });
});

describe('money', () => {
  it('formats and parses VND', () => {
    expect(money(1250000)).toBe('1.250.000đ');
    expect(money(-45000, 'auto')).toBe('−45.000đ');
    expect(compactMoney(2_300_000)).toBe('2,3Tr');
    expect(compactMoney(144_000)).toBe('144K');
    expect(parseAmount('1.250.000đ')).toBe(1250000);
    expect(parseAmount('1,250,000')).toBe(1250000);
    expect(parseAmount('12a')).toBeNull();
  });
});

describe('recurring', () => {
  it('keeps the day of month and clamps short months', () => {
    expect(nextOccurrence('2026-01-31', 'monthly', '2026-01-31')).toBe('2026-02-28');
    expect(nextOccurrence('2026-02-28', 'monthly', '2026-01-31')).toBe('2026-03-31');
    expect(nextOccurrence('2024-02-29', 'yearly', '2024-02-29')).toBe('2025-02-28');
    expect(nextOccurrence('2026-11-28', 'weekly', '2026-11-28')).toBe('2026-12-05');
  });

  it('creates deterministic due entries', () => {
    const rule: Recurring = {id: 'r1', name: 'Tiền nhà', type: 'expense', amount: 5_000_000, categoryId: 'cat-home', walletId: 'wallet-bank',
      cadence: 'monthly', startDate: '2026-09-05', nextDate: '2026-09-05', active: true};
    const {entries, rules} = dueRecurring([rule], '2026-11-28');
    expect(entries.map(item => item.id)).toEqual(['rec-r1-2026-09-05', 'rec-r1-2026-10-05', 'rec-r1-2026-11-05']);
    expect(rules[0].nextDate).toBe('2026-12-05');
    expect(dueRecurring([{...rule, active: false}], '2026-11-28').entries).toHaveLength(0);
  });
});

describe('search amounts', () => {
  it('understands the ways people type money', async () => {
    const {parseSearchAmount} = await import('../shared/money');
    expect(parseSearchAmount('65.000')).toEqual({value: 65000, exact: true});
    expect(parseSearchAmount('65,000đ')).toEqual({value: 65000, exact: true});
    expect(parseSearchAmount('65k')).toEqual({value: 65000, exact: true});
    expect(parseSearchAmount('65.5K')).toEqual({value: 65500, exact: true});
    expect(parseSearchAmount('1tr2')).toEqual({value: 1200000, exact: true});
    expect(parseSearchAmount('1.5tr')).toEqual({value: 1500000, exact: true});
    expect(parseSearchAmount('2 triệu')).toEqual({value: 2000000, exact: true});
    expect(parseSearchAmount('2m')).toEqual({value: 2000000, exact: true});
    expect(parseSearchAmount('650')).toEqual({value: 650, exact: false});
    expect(parseSearchAmount('phở')).toBeNull();
  });
});

describe('repeat scan detection', () => {
  const at = new Date(2026, 11, 3, 12, 0).getTime();
  it('matches the same amount on the same day or within three hours', () => {
    const items = [
      {kind: 'entry' as const, amount: 59000, date: '2026-12-03', time: '08:00', createdAt: at - 5 * 3600_000},
      {kind: 'entry' as const, amount: 59000, date: '2026-12-01', createdAt: at - 2 * 86400_000},
      {kind: 'inbox' as const, amount: 120000, date: '', createdAt: at - 3600_000},
    ];
    expect(findDuplicate(items, 59000, '2026-12-03', at)?.time).toBe('08:00');
    expect(findDuplicate(items, 120000, '2026-12-03', at)?.kind).toBe('inbox');
    expect(findDuplicate(items, 59000, '2026-12-02', at)).toBeUndefined();
    expect(findDuplicate(items, 0, '2026-12-03', at)).toBeUndefined();
    expect(findDuplicate(items, 60000, '2026-12-03', at)).toBeUndefined();
  });
});

describe('logging streak', () => {
  it('counts consecutive days, keeps the run alive until a whole day is missed', () => {
    const days = ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-30', '2026-12-01', '2026-12-02'];
    expect(streak(days, '2026-12-02')).toEqual({current: 3, best: 4, today: true});
    expect(streak(days, '2026-12-03')).toEqual({current: 3, best: 4, today: false});
    expect(streak(days, '2026-12-04').current).toBe(0);
    expect(streak([], '2026-12-04')).toEqual({current: 0, best: 0, today: false});
  });
});

const entry = (over: Partial<Entry>): Entry => ({id: Math.random().toString(36), type: 'expense', amount: 50_000, categoryId: 'cat-food', walletId: 'w', date: '2026-12-01', time: '', note: '', createdAt: Date.now(), ...over});

describe('note suggestions', () => {
  const history = noteHistory([
    entry({note: 'Cà phê Highlands', categoryId: 'cat-coffee', amount: 45_000}),
    entry({note: 'ca phe highlands', categoryId: 'cat-coffee', amount: 49_000, createdAt: Date.now() + 1}),
    entry({note: 'Phở bò', amount: 55_000}),
    entry({note: 'Phở bò', amount: 60_000, createdAt: Date.now() - 200 * 86400_000}),
    entry({note: 'Lẩu phở', amount: 200_000}),
    entry({note: 'Lương', type: 'income', categoryId: 'cat-salary'}),
  ], 'expense');

  it('merges notes that differ only in accents and keeps the latest category and amount', () => {
    expect(history.find(item => item.uses === 2 && item.categoryId === 'cat-coffee')).toMatchObject({note: 'ca phe highlands', amount: 49_000});
    expect(history.some(item => item.note === 'Lương')).toBe(false);
  });

  it('matches what was typed, accents ignored, word starts first', () => {
    expect(suggestNotes(history, 'pho', '').map(item => item.note)).toEqual(['Phở bò', 'Lẩu phở']);
    expect(suggestNotes(history, 'Phở bò', '')).toEqual([]);
    expect(suggestNotes(history, '', 'cat-food').map(item => item.note)).toEqual(['Phở bò']);
  });

  it('brings back the category of a note written before', () => {
    expect(categoryForNote(history, 'CA PHÊ highlands ')).toBe('cat-coffee');
    expect(categoryForNote(history, 'Bún chả')).toBeUndefined();
  });
});

describe('period comparison', () => {
  it('cuts the previous period at the same day while the current one is running', () => {
    expect(previousPeriod('month', '2026-12', '2026-12-09')).toMatchObject({from: '2026-11-01', to: '2026-11-09', partial: true});
    expect(previousPeriod('month', '2026-03', '2026-03-31')).toMatchObject({from: '2026-02-01', to: '2026-02-28'});
    expect(previousPeriod('month', '2026-11', '2026-12-09')).toMatchObject({to: '2026-10-31', partial: false});
    expect(previousPeriod('year', '2026-12', '2026-12-09')).toMatchObject({from: '2025-01-01', to: '2025-12-09', partial: true});
  });
});
