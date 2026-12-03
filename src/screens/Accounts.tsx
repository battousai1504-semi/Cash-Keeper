import {useState} from 'react';
import {ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, Ellipsis, Plus, PlusCircle, Trash2} from 'lucide-react';
import type {Entry, Transfer, Wallet} from '../../shared/types';
import {dateKey, timeKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money, formatNumber} from '../../shared/money';
import {sortedWallets, totals, uid, useStore, walletBalance} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {Empty, Field, useActions, useConfirm, useToast} from '../components/ui';
import {EntryRow} from '../components/entries';
import {EntrySheet} from '../sheets/EntrySheet';
import {PALETTE, WALLET_ICONS, WalletGlyph} from '../components/glyphs';
import {Keypad} from '../components/Keypad';
import {useRemoveWithUndo} from '../store/undo';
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
              <button type="button" className="wallet-main" onClick={() => sheets.open(<WalletDetail walletId={wallet.id} />, {full: true})}>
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

export function TransferSheet({transferId, fromId}: {transferId?: string; fromId?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const removeWithUndo = useRemoveWithUndo();
  const wallets = sortedWallets(store);
  const existing = store.get('transfer', transferId);
  const [from, setFrom] = useState(existing?.from ?? fromId ?? wallets[0]?.id ?? '');
  const [to, setTo] = useState(existing?.to ?? wallets.find(wallet => wallet.id !== from)?.id ?? '');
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
    if (!existing) return;
    close();
    await removeWithUndo([{kind: 'transfer', id: existing.id}], t('Đã xóa lần chuyển'));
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

const PAGE = 60;
type WalletItem = {kind: 'entry'; date: string; at: string; item: Entry} | {kind: 'transfer'; date: string; at: string; item: Transfer};

/** One wallet: its balance, this month's money in and out, and everything that moved through it, transfers included. */
export function WalletDetail({walletId}: {walletId: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const sheets = useSheets();
  const [shown, setShown] = useState(PAGE);
  const wallet = store.get('wallet', walletId);
  if (!wallet) return <div className="sheet-body"><p className="muted center">{t('Ví không còn trong sổ.')}</p></div>;

  const month = dateKey().slice(0, 7);
  const entries = store.list('entry').filter(entry => entry.walletId === walletId);
  const transfers = store.list('transfer').filter(item => item.from === walletId || item.to === walletId);
  const items: WalletItem[] = [
    ...entries.map(item => ({kind: 'entry' as const, date: item.date, at: `${item.time || ''}|${item.createdAt}`, item})),
    ...transfers.map(item => ({kind: 'transfer' as const, date: item.date, at: `${item.time || ''}|${item.createdAt}`, item})),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  const change = (entry: WalletItem) => entry.kind === 'entry'
    ? (entry.item.type === 'income' ? entry.item.amount : -entry.item.amount)
    : (entry.item.to === walletId ? entry.item.amount : -entry.item.amount);
  let monthIn = 0, monthOut = 0;
  for (const entry of items) {
    if (!entry.date.startsWith(month)) continue;
    const value = change(entry);
    if (value > 0) monthIn += value; else monthOut -= value;
  }
  const balance = walletBalance(store, walletId);
  const ids = entries.map(entry => entry.id);
  const groups = new Map<string, WalletItem[]>();
  for (const entry of items.slice(0, shown)) groups.set(entry.date, [...(groups.get(entry.date) ?? []), entry]);

  return (
    <div className="editor">
      <SheetHeader title={wallet.name} left={<button type="button" className="text-btn" onClick={close}>{t('Đóng')}</button>}
        right={<button type="button" className="text-btn" onClick={() => sheets.open(<WalletEditor walletId={walletId} />, {full: true})}>{t('Sửa')}</button>} />
      <div className="sheet-body">
        <section className="card total-card wallet-hero" style={{'--c': wallet.color} as React.CSSProperties}>
          <span className="wallet-icon large"><WalletGlyph icon={wallet.icon} size={32} /></span>
          <span>{t('Số dư hiện tại')}</span>
          <strong className={balance >= 0 ? 'income' : 'expense'}>{money(balance)}</strong>
          <div className="total-split">
            <div><span><ArrowDownLeft size={14} /> {t('Vào tháng này')}</span><b className="income">{money(monthIn)}</b></div>
            <div><span><ArrowUpRight size={14} /> {t('Ra tháng này')}</span><b className="expense">{money(monthOut)}</b></div>
          </div>
        </section>
        <div className="button-row nowrap">
          <button type="button" className="btn soft" onClick={() => sheets.open(<EntrySheet walletId={walletId} />, {full: true})}><Plus size={18} /> {t('Thêm giao dịch')}</button>
          <button type="button" className="btn soft" onClick={() => sheets.open(<TransferSheet fromId={walletId} />, {full: true})}><ArrowLeftRight size={18} /> {t('Chuyển tiền')}</button>
        </div>
        {items.length ? (
          <div className="entry-groups">
            {[...groups].map(([date, list]) => {
              const net = list.reduce((sum, entry) => sum + change(entry), 0);
              return (
                <section key={date} className="entry-group">
                  <header><strong>{longDayLabel(date)}</strong><span className={net < 0 ? 'expense' : 'income'}>{money(net, 'auto')}</span></header>
                  <div className="card list">
                    {list.map(entry => entry.kind === 'entry'
                      ? <EntryRow key={entry.item.id} store={store} entry={entry.item} ids={ids} />
                      : <WalletTransferRow key={entry.item.id} transfer={entry.item} walletId={walletId} />)}
                  </div>
                </section>
              );
            })}
            {items.length > shown && <button type="button" className="btn soft" onClick={() => setShown(shown + PAGE)}>{t('Xem thêm')}</button>}
          </div>
        ) : <Empty title={t('Ví chưa có giao dịch')} text={t('Khoản thu, chi và chuyển tiền của ví này sẽ hiện ở đây.')} />}
      </div>
    </div>
  );
}

function WalletTransferRow({transfer, walletId}: {transfer: Transfer; walletId: string}) {
  const store = useStore();
  const sheets = useSheets();
  const incoming = transfer.to === walletId;
  const other = store.get('wallet', incoming ? transfer.from : transfer.to);
  return (
    <button type="button" className="entry-row" onClick={() => sheets.open(<TransferSheet transferId={transfer.id} />, {full: true})}>
      <span className="wallet-icon transfer-icon" style={{'--c': other?.color} as React.CSSProperties}><ArrowLeftRight size={20} /></span>
      <span className="entry-copy">
        <strong>{incoming ? t('Nhận từ {name}', {name: other?.name ?? '?'}) : t('Chuyển đến {name}', {name: other?.name ?? '?'})}</strong>
        <span>{t('Chuyển tiền')}{transfer.time ? ` · ${transfer.time}` : ''}{transfer.note ? ` · ${transfer.note}` : ''}</span>
      </span>
      <strong className={`entry-amount ${incoming ? 'income' : 'expense'}`}>{money(transfer.amount, incoming ? '+' : '-')}</strong>
    </button>
  );
}
