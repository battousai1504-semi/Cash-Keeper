import {useState} from 'react';
import {ArrowLeftRight, ArrowRight, Ellipsis, PlusCircle, Trash2} from 'lucide-react';
import type {Transfer, Wallet} from '../../shared/types';
import {dateKey, timeKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money, formatNumber} from '../../shared/money';
import {sortedWallets, totals, uid, useStore, walletBalance} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {Field, useActions, useConfirm, useToast} from '../components/ui';
import {PALETTE, WALLET_ICONS, WalletGlyph} from '../components/glyphs';
import {Keypad} from '../components/Keypad';
import {t} from '../i18n';

export function Accounts() {
  const store = useStore();
  const sheets = useSheets();
  const actions = useActions();
  const confirm = useConfirm();
  const toast = useToast();
  const wallets = sortedWallets(store);
  const balances = new Map(wallets.map(wallet => [wallet.id, walletBalance(store, wallet.id)]));
  const total = [...balances.values()].reduce((sum, value) => sum + value, 0);
  const all = totals(store.list('entry'));
  const transfers = [...store.list('transfer')].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

  const menu = (wallet: Wallet) => actions([
    {label: t('Sửa ví'), onSelect: () => { sheets.open(<WalletEditor walletId={wallet.id} />, {full: true}); }},
    ...(!wallet.isDefault ? [{label: t('Đặt làm ví mặc định'), onSelect: async () => {
      await store.commit(wallets.map(item => ({kind: 'wallet' as const, id: item.id, data: {...item, isDefault: item.id === wallet.id}})));
      toast(t('{name} là ví mặc định', {name: wallet.name}));
    }}] : []),
    {label: t('Xóa ví'), danger: true, onSelect: async () => {
      if (wallets.length <= 1) return toast(t('Cần giữ ít nhất một ví.'), 'error');
      const used = store.list('entry').some(entry => entry.walletId === wallet.id) || store.list('transfer').some(item => item.from === wallet.id || item.to === wallet.id)
        || store.list('recurring').some(rule => rule.walletId === wallet.id);
      if (used) return toast(t('Ví còn giao dịch nên chưa xóa được.'), 'error');
      if (await confirm(t('Xóa ví?'), t('“{name}” sẽ bị xóa khỏi sổ.', {name: wallet.name}))) await store.remove('wallet', wallet.id);
    }},
  ], wallet.name);

  return (
    <div className="screen accounts">
      <h1 className="large-title">{t('Tài khoản')}</h1>
      <section className="card total-card">
        <span>{t('Tổng số dư')}</span>
        <strong className={total >= 0 ? 'income' : 'expense'}>{money(total)}</strong>
        <div className="total-split">
          <div><span>{t('Tổng thu')}</span><b className="income">{money(all.income)}</b></div>
          <div><span>{t('Tổng chi')}</span><b className="expense">{money(all.expense)}</b></div>
        </div>
      </section>
      <div className="wallet-list">
        {wallets.map(wallet => {
          const balance = balances.get(wallet.id) ?? 0;
          return (
            <div key={wallet.id} className="card wallet-card" style={{'--c': wallet.color} as React.CSSProperties}>
              <button type="button" className="wallet-main" onClick={() => sheets.open(<WalletEditor walletId={wallet.id} />, {full: true})}>
                <span className="wallet-icon"><WalletGlyph icon={wallet.icon} size={24} /></span>
                <span className="wallet-copy">
                  <span className="wallet-name">{wallet.name}{wallet.isDefault && <span className="badge">{t('Mặc định')}</span>}</span>
                  <strong className={balance >= 0 ? 'income' : 'expense'}>{money(balance)}</strong>
                </span>
              </button>
              <button type="button" className="round-btn plain" aria-label={t('Tùy chọn {name}', {name: wallet.name})} onClick={() => menu(wallet)}><Ellipsis size={22} /></button>
            </div>
          );
        })}
      </div>
      <div className="button-row">
        <button type="button" className="btn primary" onClick={() => sheets.open(<TransferSheet />, {full: true})}><ArrowLeftRight size={20} /> {t('Chuyển tiền')}</button>
        <button type="button" className="btn dashed" onClick={() => sheets.open(<WalletEditor />, {full: true})}><PlusCircle size={20} /> {t('Thêm ví')}</button>
      </div>
      <h2 className="section-title">{t('Lịch sử chuyển tiền')}</h2>
      {transfers.length ? (
        <div className="card list">
          {transfers.map(transfer => {
            const from = store.get('wallet', transfer.from), to = store.get('wallet', transfer.to);
            return (
              <button key={transfer.id} type="button" className="transfer-row" onClick={() => sheets.open(<TransferSheet transferId={transfer.id} />, {full: true})}>
                <span className="wallet-icon small" style={{'--c': from?.color} as React.CSSProperties}><WalletGlyph icon={from?.icon ?? 'wallet'} size={16} /></span>
                <ArrowRight size={16} className="muted" />
                <span className="wallet-icon small" style={{'--c': to?.color} as React.CSSProperties}><WalletGlyph icon={to?.icon ?? 'wallet'} size={16} /></span>
                <span className="entry-copy">
                  <strong>{from?.name ?? '?'} → {to?.name ?? '?'}</strong>
                  <span>{longDayLabel(transfer.date)}{transfer.time ? t(' lúc {time}', {time: transfer.time}) : ''}{transfer.note ? ` · ${transfer.note}` : ''}</span>
                </span>
                <strong className="accent">{money(transfer.amount)}</strong>
              </button>
            );
          })}
        </div>
      ) : <p className="muted small pad">{t('Chưa có lần chuyển tiền nào giữa các ví.')}</p>}
    </div>
  );
}

export function WalletEditor({walletId}: {walletId?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const existing = store.get('wallet', walletId);
  const [name, setName] = useState(existing?.name ?? '');
  const [icon, setIcon] = useState(existing?.icon ?? 'wallet');
  const [color, setColor] = useState(existing?.color ?? PALETTE[2]);
  const [opening, setOpening] = useState(String(existing?.opening ?? ''));

  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, icon, color, opening]));
  const save = async () => {
    const clean = name.trim();
    if (!clean) return toast(t('Nhập tên ví.'), 'error');
    if (store.list('wallet').some(wallet => wallet.id !== existing?.id && wallet.name.toLowerCase() === clean.toLowerCase())) return toast(t('Tên ví đã có.'), 'error');
    const raw = opening.replace(/[.,\s₫đ]/g, '');
    if (raw && !/^-?\d{1,12}$/.test(raw)) return toast(t('Số dư ban đầu không hợp lệ.'), 'error');
    const wallet: Wallet = {
      id: existing?.id ?? uid(), name: clean, icon, color, opening: Number(raw || 0),
      order: existing?.order ?? store.list('wallet').length,
    };
    if (existing?.isDefault) wallet.isDefault = true;
    await store.put('wallet', wallet);
    toast(t('Đã lưu ví'));
    close();
  };

  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa ví') : t('Ví mới')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <div className="category-hero">
          <span className="wallet-icon large" style={{'--c': color} as React.CSSProperties}><WalletGlyph icon={icon} size={40} /></span>
        </div>
        <Field label={t('Tên ví')}><input value={name} maxLength={60} placeholder="VD: Vietcombank, Momo" onChange={event => setName(event.target.value)} /></Field>
        <Field label={t('Số dư ban đầu')} hint={t('Số tiền đang có trong ví lúc bắt đầu ghi sổ. Có thể âm với thẻ tín dụng.')}>
          <input value={opening} inputMode="numeric" placeholder="0" onChange={event => setOpening(event.target.value)} />
        </Field>
        <section className="editor-section">
          <h3>{t('Biểu tượng')}</h3>
          <div className="icon-grid">
            {Object.entries(WALLET_ICONS).map(([key, item]) => (
              <button key={key} type="button" className={key === icon ? 'selected' : ''} aria-label={item.label} onClick={() => setIcon(key)}><WalletGlyph icon={key} size={22} /></button>
            ))}
          </div>
        </section>
        <section className="editor-section">
          <h3>{t('Màu')}</h3>
          <div className="color-grid">
            {PALETTE.map(item => <button key={item} type="button" aria-label={item} className={item === color ? 'selected' : ''} style={{background: item}} onClick={() => setColor(item)} />)}
          </div>
        </section>
      </div>
    </div>
  );
}

export function TransferSheet({transferId}: {transferId?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const confirm = useConfirm();
  const wallets = sortedWallets(store);
  const existing = store.get('transfer', transferId);
  const [from, setFrom] = useState(existing?.from ?? wallets[0]?.id ?? '');
  const [to, setTo] = useState(existing?.to ?? wallets[1]?.id ?? '');
  const [amount, setAmount] = useState(existing?.amount ?? 0);
  const [date, setDate] = useState(existing?.date ?? dateKey());
  const [note, setNote] = useState(existing?.note ?? '');
  const [keypad, setKeypad] = useState(!existing);

  const cancel = useRequestClose();
  useDiscardGuard(useChanged([from, to, amount, date, note]));
  if (wallets.length < 2) {
    return <div className="editor"><SheetHeader title={t('Chuyển tiền')} right={<button type="button" className="text-btn" onClick={close}>{t('Đóng')}</button>} />
      <div className="sheet-body"><p className="muted">{t('Cần ít nhất hai ví để chuyển tiền.')}</p></div></div>;
  }
  const save = async () => {
    if (!amount) { setKeypad(true); return toast(t('Nhập số tiền.'), 'error'); }
    if (from === to) return toast(t('Chọn hai ví khác nhau.'), 'error');
    const transfer: Transfer = {
      id: existing?.id ?? uid(), from, to, amount, date, time: existing?.time ?? timeKey(), note: note.trim(),
      createdBy: existing?.createdBy ?? store.user.id, createdAt: existing?.createdAt ?? Date.now(),
    };
    await store.put('transfer', transfer);
    toast(t('Đã lưu lần chuyển'));
    close();
  };
  const remove = async () => {
    if (existing && await confirm(t('Xóa lần chuyển?'), t('Số dư hai ví sẽ được tính lại.'))) {
      await store.remove('transfer', existing.id);
      close();
    }
  };
  const picker = (value: string, onChange: (id: string) => void) => (
    <div className="wallet-picker">
      {wallets.map(wallet => (
        <button key={wallet.id} type="button" className={wallet.id === value ? 'selected' : ''} style={{'--c': wallet.color} as React.CSSProperties} onClick={() => onChange(wallet.id)}>
          <span className="wallet-icon small"><WalletGlyph icon={wallet.icon} size={16} /></span>{wallet.name}
        </button>
      ))}
    </div>
  );
  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa lần chuyển') : t('Chuyển tiền')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body editor-body" onClick={event => { if (!(event.target as HTMLElement).closest('.amount-display, .keypad')) setKeypad(false); }}>
        <button type="button" className={`amount-display accent ${keypad ? 'editing' : ''}`} onClick={() => setKeypad(true)}>
          <span className="amount-value" style={{'--len': formatNumber(amount).length} as React.CSSProperties}>{formatNumber(amount)}</span><span className="amount-unit">{t('đ')}</span>
          {keypad && <span className="caret" />}
        </button>
        <section className="editor-section"><h3>{t('Từ ví')}</h3>{picker(from, setFrom)}</section>
        <section className="editor-section"><h3>{t('Đến ví')}</h3>{picker(to, setTo)}</section>
        <Field label={t('Ngày')}><input type="date" value={date} onChange={event => event.target.value && setDate(event.target.value)} /></Field>
        <Field label={t('Ghi chú')}><input value={note} maxLength={300} placeholder={t('VD: Rút tiền mặt')} onFocus={() => setKeypad(false)} onChange={event => setNote(event.target.value)} /></Field>
        {existing && <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa lần chuyển')}</button>}
        <div style={{height: keypad ? 330 : 24}} />
      </div>
      {keypad && <Keypad value={amount} onChange={setAmount} onDone={() => setKeypad(false)} />}
    </div>
  );
}
