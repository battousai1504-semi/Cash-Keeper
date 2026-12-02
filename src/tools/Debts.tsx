import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {Debt} from '../../shared/types';
import {dateKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money} from '../../shared/money';
import {uid, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {Avatar, Empty, Field, MoneyInput, Segmented, useConfirm, useToast} from '../components/ui';
import {t} from '../i18n';

const remaining = (debt: Debt) => debt.amount - debt.payments.reduce((sum, item) => sum + item.amount, 0);

export function DebtsPage() {
  const store = useStore();
  const sheets = useSheets();
  const [direction, setDirection] = useState<Debt['direction']>('lent');
  const debts = store.list('debt');
  const owedToMe = debts.filter(debt => debt.direction === 'lent').reduce((sum, debt) => sum + remaining(debt), 0);
  const iOwe = debts.filter(debt => debt.direction === 'borrowed').reduce((sum, debt) => sum + remaining(debt), 0);
  const shown = debts.filter(debt => debt.direction === direction).sort((a, b) => remaining(b) - remaining(a));
  return (
    <div className="stack">
      <div className="stat-pair">
        <div className="stat-card income"><div><span>{t('Người khác nợ mình')}</span><strong>{money(owedToMe)}</strong></div></div>
        <div className="stat-card expense"><div><span>{t('Mình đang nợ')}</span><strong>{money(iOwe)}</strong></div></div>
      </div>
      <Segmented value={direction} onChange={setDirection} options={[['lent', t('Cho vay')], ['borrowed', t('Đi vay')]]} />
      {shown.length ? (
        <div className="card list">
          {shown.map(debt => {
            const left = remaining(debt);
            return (
              <button key={debt.id} type="button" className="entry-row" onClick={() => sheets.open(<DebtDetail id={debt.id} />, {full: true})}>
                <Avatar name={debt.name} size={44} />
                <span className="entry-copy"><strong>{debt.name}</strong><span>{left ? t('Còn {left} / {total}', {left: money(left), total: money(debt.amount)}) : t('Đã trả đủ ✓')}{debt.due ? t(' · hạn {date}', {date: longDayLabel(debt.due)}) : ''}</span></span>
                <strong className={`entry-amount ${left ? (direction === 'lent' ? 'income' : 'expense') : 'muted'}`}>{money(left)}</strong>
              </button>
            );
          })}
        </div>
      ) : <Empty title={direction === 'lent' ? t('Không ai nợ bạn') : t('Bạn không nợ ai')} text={t('Ghi lại để không quên ai mượn tiền, ai cần trả.')} />}
      <button type="button" className="btn primary block" onClick={() => sheets.open(<DebtEditor direction={direction} />, {full: true})}><Plus size={18} /> {direction === 'lent' ? t('Thêm khoản cho vay') : t('Thêm khoản đi vay')}</button>
    </div>
  );
}

function DebtEditor({id, direction: initialDirection = 'lent'}: {id?: string; direction?: Debt['direction']}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const existing = store.get('debt', id);
  const [name, setName] = useState(existing?.name ?? '');
  const [direction, setDirection] = useState(existing?.direction ?? initialDirection);
  const [amount, setAmount] = useState(existing?.amount ?? 0);
  const [date, setDate] = useState(existing?.date ?? dateKey());
  const [due, setDue] = useState(existing?.due ?? '');
  const [note, setNote] = useState(existing?.note ?? '');
  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, direction, amount, date, due, note]));
  const save = async () => {
    if (!name.trim() || !amount) return toast(t('Nhập tên và số tiền.'), 'error');
    const paid = existing ? existing.amount - remaining(existing) : 0;
    if (amount < paid) return toast(t('Đã trả {amount}, số tiền không thể nhỏ hơn.', {amount: money(paid)}), 'error');
    await store.put('debt', {id: existing?.id ?? uid(), name: name.trim(), direction, amount, date, due, note: note.trim(), payments: existing?.payments ?? []});
    close();
  };
  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa khoản nợ') : t('Khoản nợ mới')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <Segmented value={direction} onChange={setDirection} options={[['lent', t('Mình cho vay')], ['borrowed', t('Mình đi vay')]]} />
        <Field label={t('Tên người')}><input value={name} maxLength={80} placeholder={t('VD: Anh Tuấn')} onChange={event => setName(event.target.value)} /></Field>
        <Field label={t('Số tiền')}><MoneyInput value={amount} onChange={setAmount} /></Field>
        <div className="form-row">
          <Field label={t('Ngày vay')}><input type="date" value={date} onChange={event => event.target.value && setDate(event.target.value)} /></Field>
          <Field label={t('Hẹn trả')}><input type="date" value={due} onChange={event => setDue(event.target.value)} /></Field>
        </div>
        <Field label={t('Ghi chú')}><input value={note} maxLength={300} onChange={event => setNote(event.target.value)} /></Field>
      </div>
    </div>
  );
}

function DebtDetail({id}: {id: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const sheets = useSheets();
  const confirm = useConfirm();
  const debt = store.get('debt', id);
  const [amount, setAmount] = useState(0);
  if (!debt) return null;
  const left = remaining(debt);
  const pay = async (value: number) => {
    if (!value || value > left) return;
    await store.put('debt', {...debt, payments: [...debt.payments, {id: uid(), amount: value, date: dateKey(), note: ''}]});
    setAmount(0);
  };
  return (
    <div className="editor">
      <SheetHeader title={debt.name} subtitle={debt.direction === 'lent' ? t('Cho vay') : t('Đi vay')}
        left={<button type="button" className="text-btn" onClick={() => sheets.open(<DebtEditor id={debt.id} />, {full: true})}>{t('Sửa')}</button>}
        right={<button type="button" className="text-btn strong" onClick={close}>{t('Xong')}</button>} />
      <div className="sheet-body">
        <section className="card total-card small">
          <span>{t('Còn lại')}</span>
          <strong className={left ? (debt.direction === 'lent' ? 'income' : 'expense') : ''}>{money(left)}</strong>
          <small className="muted">{t('Tổng {amount} · từ {date}', {amount: money(debt.amount), date: longDayLabel(debt.date)})}</small>
        </section>
        {debt.note && <p className="muted">{debt.note}</p>}
        {left > 0 && (
          <section className="card">
            <Field label={t('Ghi nhận trả tiền')}><MoneyInput value={amount} onChange={setAmount} /></Field>
            <div className="button-row">
              <button type="button" className="btn primary" disabled={!amount || amount > left} onClick={() => pay(amount)}>{t('Ghi trả')}</button>
              <button type="button" className="btn soft" onClick={() => pay(left)}>{t('Trả hết')}</button>
            </div>
          </section>
        )}
        <h2 className="group-title">{t('Các lần trả')}</h2>
        <div className="card list">
          {debt.payments.length ? [...debt.payments].reverse().map(item => (
            <div key={item.id} className="simple-row static"><span>{longDayLabel(item.date)}</span><strong>{money(item.amount)}</strong></div>
          )) : <p className="muted small pad">{t('Chưa trả lần nào.')}</p>}
        </div>
        <button type="button" className="danger-row" onClick={async () => {
          if (await confirm(t('Xóa khoản nợ?'), t('Khoản nợ và lịch sử trả sẽ bị xóa.'))) { await store.remove('debt', debt.id); close(); }
        }}><Trash2 size={18} /> {t('Xóa khoản nợ')}</button>
      </div>
    </div>
  );
}
