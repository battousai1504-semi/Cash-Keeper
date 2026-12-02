import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {Cadence, EntryType, Recurring} from '../../shared/types';
import {dateKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money} from '../../shared/money';
const CADENCES: Record<Cadence, string> = {daily: t('Hằng ngày'), weekly: t('Hằng tuần'), monthly: t('Hằng tháng'), yearly: t('Hằng năm')};
const CADENCE_SHORT: Record<Cadence, string> = {daily: t('Ngày'), weekly: t('Tuần'), monthly: t('Tháng'), yearly: t('Năm')};
import {defaultWallet, sortedCategories, sortedWallets, uid, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {CategoryIcon, Empty, Field, MoneyInput, Segmented, Toggle, WalletChips, useConfirm, useToast} from '../components/ui';
import {t} from '../i18n';

export function RecurringPage() {
  const store = useStore();
  const sheets = useSheets();
  const rules = [...store.list('recurring')].sort((a, b) => Number(b.active) - Number(a.active) || a.nextDate.localeCompare(b.nextDate));
  const monthly = rules.filter(rule => rule.active && rule.type === 'expense').reduce((sum, rule) => sum + rule.amount * ({daily: 30, weekly: 4.3, monthly: 1, yearly: 1 / 12}[rule.cadence]), 0);
  return (
    <div className="stack">
      <p className="muted">{t('Tiền nhà, điện nước, lương, học phí… được tự ghi vào sổ khi đến hạn, mỗi lần mở app.')}</p>
      {rules.length > 0 && <section className="card total-card small"><span>{t('Chi cố định ước tính mỗi tháng')}</span><strong className="expense">{money(Math.round(monthly))}</strong></section>}
      {rules.length ? (
        <div className="card list">
          {rules.map(rule => (
            <button key={rule.id} type="button" className={`entry-row ${rule.active ? '' : 'inactive'}`} onClick={() => sheets.open(<RecurringEditor id={rule.id} />, {full: true})}>
              <CategoryIcon category={store.get('category', rule.categoryId)} size={44} />
              <span className="entry-copy"><strong>{rule.name}</strong><span>{CADENCES[rule.cadence]} · {rule.active ? t('lần tới {date}', {date: longDayLabel(rule.nextDate)}) : t('đang tạm dừng')}</span></span>
              <strong className={`entry-amount ${rule.type}`}>{money(rule.amount, rule.type === 'income' ? '+' : '-')}</strong>
            </button>
          ))}
        </div>
      ) : <Empty title={t('Chưa có giao dịch định kỳ')} />}
      <button type="button" className="btn primary block" onClick={() => sheets.open(<RecurringEditor />, {full: true})}><Plus size={18} /> {t('Thêm lịch')}</button>
    </div>
  );
}

function RecurringEditor({id}: {id?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const confirm = useConfirm();
  const existing = store.get('recurring', id);
  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<EntryType>(existing?.type ?? 'expense');
  const [amount, setAmount] = useState(existing?.amount ?? 0);
  const [categoryId, setCategoryId] = useState(existing?.categoryId ?? '');
  const [walletId, setWalletId] = useState(existing?.walletId ?? defaultWallet(store)?.id ?? '');
  const [cadence, setCadence] = useState<Cadence>(existing?.cadence ?? 'monthly');
  const [nextDate, setNextDate] = useState(existing?.nextDate ?? dateKey());
  const [active, setActive] = useState(existing?.active ?? true);
  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, type, amount, categoryId, walletId, cadence, nextDate, active]));
  const categories = sortedCategories(store, type);
  const category = categories.find(item => item.id === categoryId) ?? categories[0];

  const save = async () => {
    if (!name.trim() || !amount || !category || !walletId) return toast(t('Nhập tên, số tiền, danh mục và ví.'), 'error');
    const rule: Recurring = {
      id: existing?.id ?? uid(), name: name.trim(), type, amount, categoryId: category.id, walletId, cadence,
      startDate: existing && existing.nextDate === nextDate && existing.cadence === cadence ? existing.startDate : nextDate,
      nextDate: active && nextDate < dateKey() && existing?.active === false ? dateKey() : nextDate, active,
    };
    await store.put('recurring', rule);
    toast(nextDate <= dateKey() && active ? t('Đã lưu. Khoản đến hạn sẽ được ghi ngay.') : t('Đã lưu lịch'));
    close();
  };
  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa lịch') : t('Lịch mới')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <Segmented value={type} onChange={setType} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        <Field label={t('Tên')}><input value={name} maxLength={80} placeholder={t('VD: Tiền nhà')} onChange={event => setName(event.target.value)} /></Field>
        <Field label={t('Số tiền')}><MoneyInput value={amount} onChange={setAmount} /></Field>
        <section className="editor-section"><h3>{t('Danh mục')}</h3>
          <div className="category-grid">
            {categories.map(item => (
              <button key={item.id} type="button" className={`category-cell ${item.id === category?.id ? 'selected' : ''}`} style={{'--c': item.color} as React.CSSProperties} onClick={() => setCategoryId(item.id)}>
                <CategoryIcon category={item} size={42} /><span>{item.name}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="editor-section"><h3>{t('Ví')}</h3><WalletChips wallets={sortedWallets(store)} value={walletId} onChange={setWalletId} allLabel="" /></section>
        <section className="editor-section"><h3>{t('Lặp lại')}</h3>
          <Segmented value={cadence} onChange={setCadence} size="small" options={Object.entries(CADENCE_SHORT).map(([key, label]) => [key as Cadence, label])} />
        </section>
        <Field label={existing ? t('Lần tới') : t('Bắt đầu từ')}><input type="date" value={nextDate} onChange={event => event.target.value && setNextDate(event.target.value)} /></Field>
        <div className="toggle-row"><span>{t('Đang hoạt động')}</span><Toggle checked={active} onChange={setActive} label={t('Đang hoạt động')} /></div>
        {existing && <button type="button" className="danger-row" onClick={async () => {
          if (await confirm(t('Xóa lịch?'), t('Các giao dịch đã ghi vẫn giữ nguyên.'))) { await store.remove('recurring', existing.id); close(); }
        }}><Trash2 size={18} /> {t('Xóa lịch')}</button>}
      </div>
    </div>
  );
}
