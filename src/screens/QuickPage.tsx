import {useEffect, useMemo, useRef, useState} from 'react';
import {CheckCircle2, ScanText, Trash2} from 'lucide-react';
import type {AiReading, Category, EntryType, Inbox, Wallet} from '../../shared/types';
import {dateKey} from '../../shared/dates';
import {longDayLabel} from '../lib/format';
import {money, formatNumber} from '../../shared/money';
import {findDuplicate, fold, suggestCategoryName, type RecentItem} from '../../shared/receipt';
import {api} from '../lib/api';
import {preparePhoto} from '../lib/image';
import {readReceipt} from '../lib/ocr';
import {readWithAi} from '../lib/scan';
import {CategoryIcon, Segmented, WalletChips} from '../components/ui';
import {Keypad} from '../components/Keypad';
import {DuplicateNotice} from '../components/DuplicateNotice';
import {localize, t} from '../i18n';

interface QuickData {inbox?: Inbox; wallets?: Wallet[]; categories?: Category[]; userName?: string; done?: boolean; recent?: RecentItem[]}

/**
 * Opened in Safari by the iOS shortcut right after a screenshot. The link carries a one-time key,
 * so classifying works without signing in on Safari.
 */
export function QuickPage() {
  const id = location.pathname.split('/')[2] ?? '';
  const key = location.hash.slice(1);
  const headers = useMemo(() => ({'x-quick-key': key}), [key]);
  const [data, setData] = useState<QuickData | null>(null);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState('');
  const [type, setType] = useState<EntryType>('expense');
  const [amount, setAmount] = useState(0);
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState('');
  const [date, setDate] = useState(dateKey());
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [keypad, setKeypad] = useState(false);
  const [scan, setScan] = useState<{message: string; busy: boolean} | null>(null);
  // The amount the phone's own text recognition found, offered when the AI read a different one.
  const [otherAmount, setOtherAmount] = useState(0);
  const currentType = useRef(type);
  currentType.current = type;
  const touched = useRef({type: false, amount: false, category: false, date: false, note: false});
  const [state, setState] = useState<'edit' | 'saving' | 'saved' | 'discarded'>('edit');

  useEffect(() => {
    if (!key) { setError(t('Liên kết thiếu mã. Hãy chạy lại phím tắt.')); return; }
    api<QuickData>(`/api/quick/${encodeURIComponent(id)}`, {headers}).then(result => {
      result.categories = result.categories?.map(localize);
      result.wallets = result.wallets?.map(localize);
      setData(result);
      if (!result.inbox) return;
      const inbox = result.inbox;
      setAmount(inbox.amount ?? 0);
      setDate(inbox.date || dateKey(new Date(inbox.createdAt)));
      setTime(inbox.time || new Date(inbox.createdAt).toTimeString().slice(0, 5));
      setNote(inbox.note);
      setKeypad(!inbox.amount);
      const wallets = result.wallets ?? [];
      setWalletId((wallets.find(wallet => wallet.isDefault) ?? wallets.find(wallet => wallet.icon === 'bank') ?? wallets[0])?.id ?? '');
      const hints = suggestCategoryName(`${inbox.note} ${inbox.text}`);
      const expense = (result.categories ?? []).filter(category => category.type === 'expense').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      setCategoryId((expense.find(category => hints.some(hint => fold(category.name).includes(fold(hint)))) ?? expense[0])?.id ?? '');
    }, failure => setError(failure.message));
  }, [id, key, headers]);

  /** Fills in what the AI read, leaving alone anything already changed by hand. */
  const applyReading = (reading: AiReading, found: number) => {
    const {current} = touched;
    if (reading.amount && !current.amount) {
      setAmount(reading.amount);
      setKeypad(false);
      if (found && found !== reading.amount) setOtherAmount(found);
    }
    if (!reading.amount) return;
    const nextType = current.type ? currentType.current : reading.type;
    setType(nextType);
    if (reading.date && !current.date) {
      setDate(reading.date);
      if (reading.time) setTime(reading.time);
    }
    if (reading.note && !current.note) setNote(reading.note);
    if (!current.category) {
      const hints = suggestCategoryName(`${reading.note} ${reading.counterparty}`);
      const match = (data?.categories ?? []).filter(category => category.type === nextType)
        .find(category => hints.some(hint => fold(category.name).includes(fold(hint))));
      if (match) setCategoryId(match.id);
    }
  };

  // Load the screenshot, then replace the original PNG with a compact JPEG and a thumbnail for the app.
  useEffect(() => {
    if (!data?.inbox?.photoId) return;
    let url = '';
    let cancelled = false;
    (async () => {
      const found = data.inbox?.amount ?? 0;
      setScan({message: t('AI đang đọc ảnh…'), busy: true});
      const aiReading = readWithAi(`/api/quick/${encodeURIComponent(id)}/read`, {headers}).then(reading => {
        if (cancelled) return reading;
        if (reading) applyReading(reading, found);
        if (reading || found) setScan(reading && !reading.amount && !found ? {message: t('Chưa thấy số tiền, nhập tay giúp mình nhé.'), busy: false} : null);
        return reading;
      });
      const response = await fetch(`/api/quick/${encodeURIComponent(id)}/photo`, {headers});
      if (cancelled) return;
      if (!response.ok) {
        await aiReading;
        if (!cancelled) setScan(current => current?.busy ? null : current);
        return;
      }
      const blob = await response.blob();
      url = URL.createObjectURL(blob);
      setPhoto(url);
      const prepared = await preparePhoto(blob).catch(() => null);
      if (prepared && !cancelled) {
        await fetch(`/api/quick/${encodeURIComponent(id)}/photo?v=thumb`, {method: 'PUT', headers: {...headers, 'content-type': 'image/jpeg'}, body: prepared.thumb});
        if (blob.size > prepared.full.size * 1.3) {
          await fetch(`/api/quick/${encodeURIComponent(id)}/photo?v=full`, {method: 'PUT', headers: {...headers, 'content-type': 'image/jpeg'}, body: prepared.full});
        }
      }
      // Without the AI (switched off, offline, over the limit) the phone reads the photo when no amount is known yet.
      if (!await aiReading && !found && !cancelled) {
        setScan({message: t('Đang đọc số tiền… 0%'), busy: true});
        try {
          const result = await readReceipt(prepared?.full ?? blob, progress => { if (!cancelled) setScan({message: t('Đang đọc số tiền… {n}%', {n: Math.round(progress * 100)}), busy: true}); });
          if (cancelled) return;
          if (result.amount && !touched.current.amount) { setAmount(result.amount); setKeypad(false); }
          if (result.note && !touched.current.note) setNote(current => current || result.note);
          setScan(result.amount ? null : {message: t('Chưa thấy số tiền, nhập tay giúp mình nhé.'), busy: false});
        } catch {
          if (!cancelled) setScan({message: t('Không đọc được ảnh, nhập tay giúp mình nhé.'), busy: false});
        }
      }
    })().catch(() => {});
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [data, id, headers]);

  const categories = (data?.categories ?? []).filter(category => category.type === type).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  useEffect(() => {
    if (categories.length && !categories.some(category => category.id === categoryId)) setCategoryId(categories[0].id);
  }, [categories, categoryId]);

  const save = async () => {
    if (!amount) { setKeypad(true); return; }
    setState('saving');
    try {
      await api(`/api/quick/${encodeURIComponent(id)}`, {headers, json: {type, amount, categoryId, walletId, date, time, note}});
      setState('saved');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Không lưu được.'));
      setState('edit');
    }
  };

  const discard = async () => {
    setState('saving');
    try {
      await api(`/api/quick/${encodeURIComponent(id)}`, {method: 'DELETE', headers});
      setState('discarded');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Không bỏ được ảnh.'));
      setState('edit');
    }
  };

  if (state === 'discarded') {
    return (
      <div className="quick done">
        <Trash2 size={64} className="muted" />
        <h1>{t('Đã bỏ ảnh này')}</h1>
        <p className="muted">{t('Không có gì được ghi thêm vào sổ. Bạn có thể đóng tab này.')}</p>
      </div>
    );
  }
  if (state === 'saved' || data?.done) {
    const category = data?.categories?.find(item => item.id === categoryId);
    return (
      <div className="quick done">
        <CheckCircle2 size={72} className="income" />
        <h1>{data?.done ? t('Giao dịch này đã được lưu') : t('Đã ghi vào sổ!')}</h1>
        {!data?.done && <p className="quick-summary">{category?.emoji} {category?.name} · <b className={type}>{money(amount, type === 'income' ? '+' : '-')}</b></p>}
        <p className="muted">{t('Bạn có thể đóng tab này. Mở CashKeeper để xem giao dịch.')}</p>
      </div>
    );
  }
  const duplicate = data?.inbox && data.recent ? findDuplicate(data.recent, amount, date, data.inbox.createdAt) : undefined;
  if (error && !data) return <div className="quick done"><h1>{t('Không mở được')}</h1><p className="muted">{error}</p></div>;
  if (!data?.inbox) return <div className="quick done"><div className="spinner" /><p className="muted">{t('Đang tải ảnh chuyển khoản…')}</p></div>;

  return (
    <div className="quick">
      <header className="quick-head">
        <strong>CashKeeper</strong>
        <span className="muted small">{data.userName} · {longDayLabel(date)}</span>
      </header>
      <div className="quick-body" onClick={event => { if (!(event.target as HTMLElement).closest('.amount-display, .keypad')) setKeypad(false); }}>
        {photo && <div className="quick-photo"><img src={photo} alt={t('Ảnh chuyển khoản')} /></div>}
        {scan && <p className={`scan-status ${scan.busy ? 'busy' : ''}`} role="status"><ScanText size={16} /> {scan.message}</p>}
        {duplicate && <DuplicateNotice item={duplicate} categories={data.categories ?? []} busy={state === 'saving'} onDiscard={discard} />}
        <Segmented value={type} onChange={value => { touched.current.type = true; setType(value); }} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        <button type="button" className={`amount-display ${type} ${keypad ? 'editing' : ''}`} onClick={() => setKeypad(true)}>
          <span className="amount-sign">{type === 'income' ? '+' : '−'}</span>
          <span className="amount-value" style={{'--len': formatNumber(amount).length} as React.CSSProperties}>{formatNumber(amount)}</span>
          <span className="amount-unit">{t('đ')}</span>
          {keypad && <span className="caret" />}
        </button>
        {otherAmount > 0 && otherAmount !== amount && (
          <button type="button" className="chip other-amount" onClick={() => { touched.current.amount = true; setAmount(otherAmount); setOtherAmount(0); }}>
            {t('Hay là {amount}?', {amount: money(otherAmount)})}
          </button>
        )}
        <section className="editor-section">
          <h3>{t('Khoản này là gì?')}</h3>
          <div className="category-grid">
            {categories.map(category => (
              <button key={category.id} type="button" className={`category-cell ${category.id === categoryId ? 'selected' : ''}`} style={{'--c': category.color} as React.CSSProperties}
                onClick={() => { touched.current.category = true; setCategoryId(category.id); }}>
                <CategoryIcon category={category} size={46} /><span>{category.name}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="editor-section"><h3>{t('Ví')}</h3><WalletChips wallets={data.wallets ?? []} value={walletId} onChange={setWalletId} allLabel="" /></section>
        <div className="form-row">
          <label className="field compact"><span className="field-label">{t('Ngày')}</span><input type="date" value={date} onChange={event => { touched.current.date = true; if (event.target.value) setDate(event.target.value); }} /></label>
          <label className="field compact"><span className="field-label">{t('Giờ')}</span><input type="time" value={time} onChange={event => { touched.current.date = true; setTime(event.target.value); }} /></label>
        </div>
        <label className="field"><span className="field-label">{t('Ghi chú')}</span>
          <input value={note} maxLength={300} placeholder={t('Nội dung chuyển khoản')} onFocus={() => setKeypad(false)} onChange={event => { touched.current.note = true; setNote(event.target.value); }} /></label>
        {error && <p className="form-error">{error}</p>}
        <div style={{height: keypad ? 420 : 110}} />
      </div>
      {keypad ? <Keypad value={amount} onChange={value => { touched.current.amount = true; setAmount(value); }} onDone={() => setKeypad(false)} /> : (
        <div className="quick-save">
          <button type="button" className="btn primary block large" disabled={state === 'saving' || !amount} onClick={save}>
            {state === 'saving' ? t('Đang lưu…') : amount ? t('Lưu {amount}', {amount: money(amount)}) : t('Lưu')}
          </button>
        </div>
      )}
    </div>
  );
}
