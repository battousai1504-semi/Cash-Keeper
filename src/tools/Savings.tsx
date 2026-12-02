import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {Saving} from '../../shared/types';
import {dateKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money} from '../../shared/money';
import {uid, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {Empty, Field, MoneyInput, useConfirm, useToast} from '../components/ui';
import {STICKERS} from '../components/glyphs';
import {t} from '../i18n';

export function SavingsPage() {
  const store = useStore();
  const sheets = useSheets();
  const goals = store.list('saving');
  const saved = goals.reduce((sum, goal) => sum + goal.deposits.reduce((total, item) => total + item.amount, 0), 0);
  return (
    <div className="stack">
      <section className="card total-card small">
        <span>{t('Đã dành dụm')}</span>
        <strong className="income">{money(saved)}</strong>
      </section>
      {goals.length ? goals.map(goal => {
        const value = goal.deposits.reduce((sum, item) => sum + item.amount, 0);
        const percent = Math.min(100, Math.round(value / goal.target * 100));
        return (
          <button key={goal.id} type="button" className="card goal-card" onClick={() => sheets.open(<SavingDetail id={goal.id} />, {full: true})}>
            <span className="goal-emoji">{goal.emoji}</span>
            <span className="breakdown-copy">
              <span className="breakdown-top"><strong>{goal.name}</strong><strong>{percent}%</strong></span>
              <span className="bar"><i style={{width: `${percent}%`, background: 'var(--green)'}} /></span>
              <span className="breakdown-sub"><span>{money(value)} / {money(goal.target)}</span><span>{goal.due ? t('Hạn {date}', {date: longDayLabel(goal.due)}) : ''}</span></span>
            </span>
          </button>
        );
      }) : <Empty title={t('Chưa có mục tiêu')} text={t('Đặt mục tiêu như quỹ du lịch, mua xe, quỹ khẩn cấp… rồi bỏ heo dần.')} />}
      <button type="button" className="btn primary block" onClick={() => sheets.open(<SavingEditor />, {full: true})}><Plus size={18} /> {t('Mục tiêu mới')}</button>
    </div>
  );
}

function SavingEditor({id}: {id?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const existing = store.get('saving', id);
  const [name, setName] = useState(existing?.name ?? '');
  const [emoji, setEmoji] = useState(existing?.emoji ?? '🐷');
  const [target, setTarget] = useState(existing?.target ?? 0);
  const [due, setDue] = useState(existing?.due ?? '');
  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, emoji, target, due]));
  const save = async () => {
    if (!name.trim() || !target) return toast(t('Nhập tên và số tiền mục tiêu.'), 'error');
    const goal: Saving = {id: existing?.id ?? uid(), name: name.trim(), emoji, target, due, deposits: existing?.deposits ?? []};
    await store.put('saving', goal);
    close();
  };
  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa mục tiêu') : t('Mục tiêu mới')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <Field label={t('Tên mục tiêu')}><input value={name} maxLength={80} placeholder={t('VD: Quỹ đi Đà Lạt')} onChange={event => setName(event.target.value)} /></Field>
        <Field label={t('Số tiền cần có')}><MoneyInput value={target} onChange={setTarget} /></Field>
        <Field label={t('Ngày dự kiến (tùy chọn)')}><input type="date" value={due} onChange={event => setDue(event.target.value)} /></Field>
        <section className="editor-section"><h3>{t('Biểu tượng')}</h3>
          <div className="emoji-grid">{STICKERS.slice(0, 40).map(item => <button key={item} type="button" className={item === emoji ? 'selected' : ''} onClick={() => setEmoji(item)}>{item}</button>)}</div>
        </section>
      </div>
    </div>
  );
}

function SavingDetail({id}: {id: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const sheets = useSheets();
  const confirm = useConfirm();
  const goal = store.get('saving', id);
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState('');
  const [withdraw, setWithdraw] = useState(false);
  if (!goal) return null;
  const value = goal.deposits.reduce((sum, item) => sum + item.amount, 0);
  const add = async () => {
    if (!amount) return;
    if (withdraw && amount > value) return;
    // Withdrawals are stored by shrinking deposits from the newest one, so the list stays positive.
    let deposits = [...goal.deposits];
    if (withdraw) {
      let left = amount;
      deposits = deposits.reverse().map(item => {
        const take = Math.min(item.amount, left);
        left -= take;
        return {...item, amount: item.amount - take};
      }).filter(item => item.amount > 0).reverse();
    } else {
      deposits.push({id: uid(), amount, date: dateKey(), note: note.trim()});
    }
    await store.put('saving', {...goal, deposits});
    setAmount(0);
    setNote('');
  };
  return (
    <div className="editor">
      <SheetHeader title={`${goal.emoji} ${goal.name}`} subtitle={`${money(value)} / ${money(goal.target)}`}
        left={<button type="button" className="text-btn" onClick={() => sheets.open(<SavingEditor id={goal.id} />, {full: true})}>{t('Sửa')}</button>}
        right={<button type="button" className="text-btn strong" onClick={close}>{t('Xong')}</button>} />
      <div className="sheet-body">
        <div className="piggy">
          <span>{goal.emoji}</span>
          <div className="bar big"><i style={{width: `${Math.min(100, value / goal.target * 100)}%`, background: 'var(--green)'}} /></div>
          <p>{value >= goal.target ? t('Đã đạt mục tiêu! 🎉') : t('Còn thiếu {amount}', {amount: money(goal.target - value)})}</p>
        </div>
        <section className="card">
          <div className="segmented-row">
            <button type="button" className={!withdraw ? 'chip active' : 'chip'} onClick={() => setWithdraw(false)}>{t('Bỏ heo')}</button>
            <button type="button" className={withdraw ? 'chip active' : 'chip'} onClick={() => setWithdraw(true)}>{t('Rút ra')}</button>
          </div>
          <Field label={t('Số tiền')}><MoneyInput value={amount} onChange={setAmount} /></Field>
          {!withdraw && <Field label={t('Ghi chú')}><input value={note} maxLength={200} placeholder={t('VD: Trích lương tháng 11')} onChange={event => setNote(event.target.value)} /></Field>}
          <button type="button" className="btn primary block" disabled={!amount || (withdraw && amount > value)} onClick={add}>{withdraw ? t('Rút tiền') : t('Bỏ vào heo')}</button>
        </section>
        <h2 className="group-title">{t('Lịch sử')}</h2>
        <div className="card list">
          {goal.deposits.length ? [...goal.deposits].reverse().map(item => (
            <div key={item.id} className="simple-row static"><span>{item.note || t('Bỏ heo')}<small className="muted block">{longDayLabel(item.date)}</small></span><strong className="income">+{money(item.amount)}</strong></div>
          )) : <p className="muted small pad">{t('Chưa bỏ heo lần nào.')}</p>}
        </div>
        <button type="button" className="danger-row" onClick={async () => {
          if (await confirm(t('Xóa mục tiêu?'), t('“{name}” và lịch sử bỏ heo sẽ bị xóa.', {name: goal.name}))) { await store.remove('saving', goal.id); close(); }
        }}><Trash2 size={18} /> {t('Xóa mục tiêu')}</button>
      </div>
    </div>
  );
}
