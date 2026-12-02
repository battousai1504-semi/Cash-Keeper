import {useMemo, useState} from 'react';
import {AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Ellipsis, Plus, ReceiptText, Trash2} from 'lucide-react';
import type {Budget as BudgetRecord} from '../../shared/types';
import {dateKey, daysInMonth, shiftMonth} from '../../shared/dates';
import {monthLabel} from '../lib/format';
import {money, formatNumber} from '../../shared/money';
import {budgetFor, categoryBudgets, filterEntries, sortedCategories, uid, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {CategoryIcon, Empty, useConfirm, useToast} from '../components/ui';
import {Keypad} from '../components/Keypad';
import {SearchSheet} from '../sheets/Browse';
import {t} from '../i18n';

function Ring({percent, color}: {percent: number; color: string}) {
  const radius = 84, circumference = 2 * Math.PI * radius;
  const shown = Math.min(100, Math.max(0, percent));
  return (
    <svg className="ring" viewBox="0 0 200 200" role="img" aria-label={t('Đã chi {n}%', {n: percent})}>
      <circle cx="100" cy="100" r={radius} fill="none" stroke="var(--fill)" strokeWidth="22" />
      <circle cx="100" cy="100" r={radius} fill="none" stroke={color} strokeWidth="22" strokeLinecap="round"
        strokeDasharray={`${shown / 100 * circumference} ${circumference}`} transform="rotate(-90 100 100)" className="ring-progress" />
      <text x="100" y="104" textAnchor="middle" className="ring-value">{percent}%</text>
      <text x="100" y="132" textAnchor="middle" className="ring-label">{t('đã chi')}</text>
    </svg>
  );
}

const levelColor = (percent: number) => percent >= 100 ? 'var(--red)' : percent >= 80 ? 'var(--orange)' : 'var(--green)';

export function Budget({month, setMonth}: {month: string; setMonth: (month: string) => void}) {
  const store = useStore();
  const sheets = useSheets();
  const entries = useMemo(() => filterEntries(store, {month, type: 'expense'}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, month]);
  const spent = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const budget = budgetFor(store, month);
  const limit = budget?.amount ?? 0;
  const remaining = limit - spent;
  const percent = limit ? Math.round(spent / limit * 100) : 0;
  const today = dateKey();
  const daysLeft = today.slice(0, 7) === month ? daysInMonth(month) - Number(today.slice(8)) + 1 : month > today.slice(0, 7) ? daysInMonth(month) : 0;
  const perDay = limit && daysLeft ? Math.max(0, Math.floor(remaining / daysLeft)) : null;
  const byCategory = new Map<string, number>();
  for (const entry of entries) byCategory.set(entry.categoryId, (byCategory.get(entry.categoryId) ?? 0) + entry.amount);
  const breakdown = [...byCategory].sort((a, b) => b[1] - a[1]);
  const limits = categoryBudgets(store, month);

  return (
    <div className="screen budget">
      <div className="center-title">
        <h1>{t('Ngân sách tháng')}</h1>
        <div className="period-nav inline">
          <button type="button" className="round-btn small" aria-label={t('Tháng trước')} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} /></button>
          <span>{monthLabel(month)}</span>
          <button type="button" className="round-btn small" aria-label={t('Tháng sau')} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} /></button>
        </div>
      </div>

      <section className="card budget-card">
        {limit ? <Ring percent={percent} color={levelColor(percent)} /> : (
          <div className="budget-empty"><strong>{t('Chưa đặt ngân sách')}</strong><p>{t('Đặt hạn mức để biết mỗi ngày còn tiêu được bao nhiêu.')}</p></div>
        )}
        <div className="budget-columns">
          <div><span>{t('Đã chi')}</span><strong className="expense">{money(spent)}</strong></div>
          <div><span>{remaining < 0 && limit ? t('Vượt') : t('Còn lại')}</span><strong className={remaining < 0 ? 'expense' : 'income'}>{limit ? money(Math.abs(remaining)) : '—'}</strong></div>
          <div><span>{t('Ngân sách')}</span><strong>{limit ? money(limit) : '—'}</strong></div>
        </div>
        {limit > 0 && percent >= 80 && (
          <p className={`budget-alert ${percent >= 100 ? 'over' : ''}`}><AlertTriangle size={16} /> {percent >= 100 ? t('Đã vượt ngân sách tháng này.') : t('Đã dùng {n}% ngân sách. Chậm lại chút nhé!', {n: percent})}</p>
        )}
        <button type="button" className="btn primary block" onClick={() => sheets.open(<BudgetEditor month={month} />, {full: true})}>{limit ? t('Sửa ngân sách') : t('Đặt ngân sách')}</button>
      </section>

      <div className="mini-cards">
        <div className="card mini-card"><span><CalendarDays size={16} /> {t('Chi mỗi ngày')}</span><strong>{perDay === null ? '—' : money(perDay)}</strong><small>{daysLeft ? t('còn {n} ngày', {n: daysLeft}) : t('tháng đã qua')}</small></div>
        <div className="card mini-card"><span><ReceiptText size={16} /> {t('Số giao dịch')}</span><strong>{entries.length}</strong><small>{t('khoản chi tháng này')}</small></div>
      </div>

      <section className="card">
        <header className="card-head"><h2>{t('Hạn mức theo danh mục')}</h2>
          <button type="button" className="round-btn small tinted" aria-label={t('Thêm hạn mức danh mục')} onClick={() => sheets.open(<BudgetEditor month={month} forCategory />, {full: true})}><Plus size={18} /></button></header>
        {limits.length ? limits.map(item => {
          const category = store.get('category', item.categoryId);
          const used = byCategory.get(item.categoryId) ?? 0;
          const value = Math.round(used / item.amount * 100);
          return (
            <button key={item.id} type="button" className="limit-row" onClick={() => sheets.open(<BudgetEditor month={month} budgetId={item.id} forCategory />, {full: true})}>
              <CategoryIcon category={category} size={40} />
              <span className="breakdown-copy">
                <span className="breakdown-top"><strong>{category?.name ?? t('Khác')}</strong><strong className={value >= 100 ? 'expense' : ''}>{value}%</strong></span>
                <span className="bar"><i style={{width: `${Math.min(100, value)}%`, background: levelColor(value)}} /></span>
                <span className="breakdown-sub"><span>{money(used)} / {money(item.amount)}</span><span>{used <= item.amount ? t('còn {amount}', {amount: money(item.amount - used)}) : t('vượt {amount}', {amount: money(used - item.amount)})}</span></span>
              </span>
            </button>
          );
        }) : <p className="muted small">{t('Đặt hạn mức riêng cho ăn uống, mua sắm… để được nhắc khi sắp vượt.')}</p>}
      </section>

      <section className="card">
        <header className="card-head"><h2>{t('Chi theo danh mục')}</h2><Ellipsis size={20} className="accent" /></header>
        {breakdown.length ? breakdown.map(([categoryId, sum]) => {
          const category = store.get('category', categoryId);
          return (
            <button key={categoryId} type="button" className="simple-row" onClick={() => sheets.open(<SearchSheet categoryId={categoryId} month={month} type="expense" />, {full: true})}>
              <CategoryIcon category={category} size={40} />
              <span>{category?.name ?? t('Khác')}</span>
              <strong>{money(sum)}</strong>
            </button>
          );
        }) : <Empty title={t('Chưa có khoản chi tháng này')} />}
      </section>
    </div>
  );
}

export function BudgetEditor({month, budgetId, forCategory}: {month: string; budgetId?: string; forCategory?: boolean}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const confirm = useConfirm();
  const current = budgetId ? store.get('budget', budgetId) : forCategory ? undefined : budgetFor(store, month);
  const categories = sortedCategories(store, 'expense');
  const [categoryId, setCategoryId] = useState(current?.categoryId ?? (forCategory ? categories[0]?.id ?? '' : ''));
  const [amount, setAmount] = useState(current?.amount ?? 0);

  const cancel = useRequestClose();
  useDiscardGuard(useChanged([categoryId, amount]));
  const save = async () => {
    if (!amount) return toast(t('Nhập hạn mức.'), 'error');
    // Editing in a later month creates a new budget from that month on, so earlier months keep their own limit.
    const existing = budgetFor(store, month, categoryId);
    const record: BudgetRecord = {id: existing && existing.month === month ? existing.id : uid(), month, categoryId, amount};
    await store.put('budget', record);
    toast(t('Đã lưu ngân sách'));
    close();
  };
  const remove = async () => {
    if (!current || !await confirm(t('Xóa hạn mức?'), t('Hạn mức này sẽ bị xóa khỏi mọi tháng.'))) return;
    await store.commit(store.list('budget').filter(item => item.categoryId === current.categoryId).map(item => ({kind: 'budget' as const, id: item.id, data: null})));
    close();
  };

  return (
    <div className="editor">
      <SheetHeader title={forCategory ? t('Hạn mức danh mục') : t('Ngân sách tháng')} subtitle={t('Áp dụng từ {month}', {month: monthLabel(month)})}
        left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>} right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body editor-body">
        <div className="amount-display accent editing"><span className="amount-value" style={{'--len': formatNumber(amount).length} as React.CSSProperties}>{formatNumber(amount)}</span><span className="amount-unit">{t('đ')}</span><span className="caret" /></div>
        {forCategory && (
          <section className="editor-section"><h3>{t('Danh mục')}</h3>
            <div className="category-grid">
              {categories.map(category => (
                <button key={category.id} type="button" className={`category-cell ${category.id === categoryId ? 'selected' : ''}`} style={{'--c': category.color} as React.CSSProperties}
                  onClick={() => { setCategoryId(category.id); setAmount(budgetFor(store, month, category.id)?.amount ?? amount); }}>
                  <CategoryIcon category={category} size={44} /><span>{category.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {current && <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa hạn mức')}</button>}
        <div style={{height: 330}} />
      </div>
      <Keypad value={amount} onChange={setAmount} />
    </div>
  );
}
