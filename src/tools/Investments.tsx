import {useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {Investment} from '../../shared/types';
import {money} from '../../shared/money';
import {uid, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {Empty, Field, MoneyInput, Segmented, useConfirm, useToast} from '../components/ui';
import {locale, t} from '../i18n';

const ASSETS: Record<Investment['asset'], [string, string]> = {stock: [t('Cổ phiếu / quỹ'), '📈'], gold: [t('Vàng'), '🥇'], crypto: [t('Tiền mã hóa'), '🪙'], other: [t('Khác'), '💼']};
const quantity = new Intl.NumberFormat(locale, {maximumFractionDigits: 8});

export function InvestmentsPage() {
  const store = useStore();
  const sheets = useSheets();
  const items = store.list('investment');
  const cost = items.reduce((sum, item) => sum + item.quantity * item.cost, 0);
  const value = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
  const profit = value - cost;
  return (
    <div className="stack">
      <section className="card total-card">
        <span>{t('Giá trị hiện tại')}</span>
        <strong>{money(Math.round(value))}</strong>
        <div className="total-split">
          <div><span>{t('Giá vốn')}</span><b>{money(Math.round(cost))}</b></div>
          <div><span>{t('Lãi / lỗ')}</span><b className={profit >= 0 ? 'income' : 'expense'}>{money(Math.round(profit), 'auto')}{cost ? ` (${(profit / cost * 100).toFixed(1)}%)` : ''}</b></div>
        </div>
      </section>
      {items.length ? (
        <div className="card list">
          {items.map(item => {
            const gain = (item.price - item.cost) * item.quantity;
            return (
              <button key={item.id} type="button" className="entry-row" onClick={() => sheets.open(<InvestmentEditor id={item.id} />, {full: true})}>
                <span className="goal-emoji small">{ASSETS[item.asset][1]}</span>
                <span className="entry-copy"><strong>{item.name}</strong><span>{quantity.format(item.quantity)} × {money(item.price)}</span></span>
                <span className="entry-amount stack-right"><strong>{money(Math.round(item.quantity * item.price))}</strong><small className={gain >= 0 ? 'income' : 'expense'}>{money(Math.round(gain), 'auto')}</small></span>
              </button>
            );
          })}
        </div>
      ) : <Empty title={t('Chưa có tài sản')} text={t('Theo dõi cổ phiếu, vàng, crypto… Cập nhật giá thủ công khi cần.')} />}
      <button type="button" className="btn primary block" onClick={() => sheets.open(<InvestmentEditor />, {full: true})}><Plus size={18} /> {t('Thêm tài sản')}</button>
    </div>
  );
}

function InvestmentEditor({id}: {id?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const confirm = useConfirm();
  const existing = store.get('investment', id);
  const [name, setName] = useState(existing?.name ?? '');
  const [asset, setAsset] = useState<Investment['asset']>(existing?.asset ?? 'stock');
  const [amount, setAmount] = useState(existing ? String(existing.quantity).replace('.', ',') : '');
  const [cost, setCost] = useState(existing?.cost ?? 0);
  const [price, setPrice] = useState(existing?.price ?? 0);
  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, asset, amount, cost, price]));
  const save = async () => {
    const qty = Number(amount.replace(',', '.'));
    if (!name.trim() || !Number.isFinite(qty) || qty <= 0) return toast(t('Nhập tên và số lượng.'), 'error');
    await store.put('investment', {id: existing?.id ?? uid(), name: name.trim(), asset, quantity: qty, cost, price: price || cost});
    close();
  };
  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa tài sản') : t('Tài sản mới')} left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <Segmented value={asset} onChange={setAsset} size="small" options={Object.entries(ASSETS).map(([key, [label]]) => [key as Investment['asset'], label.split(' ')[0]])} />
        <Field label={t('Tên')}><input value={name} maxLength={80} placeholder={t('VD: FPT, Vàng SJC, BTC')} onChange={event => setName(event.target.value)} /></Field>
        <Field label={t('Số lượng')}><input value={amount} inputMode="decimal" placeholder="0" onChange={event => setAmount(event.target.value)} /></Field>
        <Field label={t('Giá vốn mỗi đơn vị')}><MoneyInput value={cost} onChange={setCost} /></Field>
        <Field label={t('Giá hiện tại mỗi đơn vị')}><MoneyInput value={price} onChange={setPrice} /></Field>
        {existing && <button type="button" className="danger-row" onClick={async () => {
          if (await confirm(t('Xóa tài sản?'), t('“{name}” sẽ bị xóa.', {name: existing.name}))) { await store.remove('investment', existing.id); close(); }
        }}><Trash2 size={18} /> {t('Xóa tài sản')}</button>}
      </div>
    </div>
  );
}
