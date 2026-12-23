import {useEffect, useMemo, useRef, useState} from 'react';
import {Camera, ImagePlus, Plus, RefreshCw, ScanText, Trash2, X} from 'lucide-react';
import type {Category, Entry, EntryType} from '../../shared/types';
import {dateKey, timeKey} from '../../shared/dates';
import {money, formatNumber} from '../../shared/money';
import {findDuplicate, suggestCategoryName, fold, type RecentItem} from '../../shared/receipt';
import {categoryForNote, noteHistory, suggestNotes, type NoteSuggestion} from '../../shared/notes';
import {DuplicateNotice} from '../components/DuplicateNotice';
import {useStore, sortedCategories, sortedWallets, defaultWallet, rankCategories, uid, budgetWarning, quickAmounts} from '../store/hooks';
import type {Store} from '../store/store';
import {SheetHeader, useChanged, useCloseSheet, useDiscardGuard, useRequestClose, useSheets} from '../components/Sheet';
import {CategoryIcon, Segmented, WalletChips, useToast} from '../components/ui';
import {Keypad} from '../components/Keypad';
import {Photo} from '../components/Photo';
import {pickImage, preparePhoto} from '../lib/image';
import {readReceipt} from '../lib/ocr';
import {readWithAi} from '../lib/scan';
import {useSession} from '../session';
import {CategoryEditor} from './CategoryEditor';
import {useRemoveWithUndo} from '../store/undo';
import {t} from '../i18n';

export interface EntrySheetProps {
  entryId?: string;
  inboxId?: string;
  date?: string;
  walletId?: string;
  start?: 'camera' | 'library';
}

/** Category whose name matches words in a note or receipt ("grab" → Transport). */
function guessFromText(categories: Category[], text: string): Category | undefined {
  const hints = suggestCategoryName(text);
  return hints.length ? categories.find(category => hints.some(hint => fold(category.name).includes(fold(hint)))) : undefined;
}

function recentItems(store: Store, skipId: string): RecentItem[] {
  const since = Date.now() - 3 * 86400_000;
  return [
    ...store.list('entry').filter(entry => entry.createdAt > since || (store.meta('entry', entry.id)?.updatedAt ?? 0) > since).map(entry => ({...entry, kind: 'entry' as const})),
    ...store.list('inbox').filter(item => item.id !== skipId).map(item => ({...item, kind: 'inbox' as const})),
  ];
}

function initialCategory(store: Store, type: EntryType, note: string): string {
  const ranked = rankCategories(store, type);
  return (note && guessFromText(ranked, note) || ranked[0])?.id ?? '';
}

export function EntrySheet({entryId, inboxId, date, walletId, start}: EntrySheetProps) {
  const store = useStore();
  const session = useSession();
  const close = useCloseSheet();
  const cancel = useRequestClose();
  const sheets = useSheets();
  const toast = useToast();
  const removeWithUndo = useRemoveWithUndo();
  const existing = store.get('entry', entryId);
  const inbox = store.get('inbox', inboxId);
  const initial = useRef(existing ?? null);

  const [type, setType] = useState<EntryType>(existing?.type ?? 'expense');
  const [amount, setAmount] = useState(existing?.amount ?? inbox?.amount ?? 0);
  const [categoryId, setCategoryId] = useState(() => existing?.categoryId ?? initialCategory(store, 'expense', inbox?.note ?? ''));
  const [wallet, setWallet] = useState(existing?.walletId ?? walletId ?? defaultWallet(store)?.id ?? '');
  const [day, setDay] = useState(existing?.date ?? (inbox?.date || date || dateKey()));
  const [time, setTime] = useState(existing?.time ?? (inbox?.time || (date && date !== dateKey() ? '' : timeKey())));
  const [note, setNote] = useState(existing?.note ?? inbox?.note ?? '');
  const [photoId, setPhotoId] = useState(existing?.photoId ?? inbox?.photoId);
  const [newPhoto, setNewPhoto] = useState<{full: Blob; thumb: Blob; url: string} | null>(null);
  const [scan, setScan] = useState<{progress: number; message: string} | null>(null);
  const [keypad, setKeypad] = useState(!existing && !start && !inbox);
  const [saving, setSaving] = useState(false);
  const touched = useRef({type: !!existing, category: !!existing, amount: !!existing || !!inbox?.amount, note: !!existing, date: !!existing});
  const [noteFocus, setNoteFocus] = useState(false);

  // Most likely categories first, for the strip above the keypad.
  const ranked = useMemo(() => rankCategories(store, type),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, type]);
  const categories = sortedCategories(store, type);
  const quick = useMemo(() => quickAmounts(store, type, categoryId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, type, categoryId]);
  const wallets = sortedWallets(store);
  const history = useMemo(() => noteHistory(store.list('entry'), type),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, type]);
  const suggestions = noteFocus ? suggestNotes(history, note, categoryId) : [];

  // Ask before throwing away a new transaction or unsaved edits. Inbox items stay in the inbox anyway.
  const editedExisting = useChanged([type, amount, categoryId, wallet, day, time, note, photoId, !!newPhoto]);
  const dirty = !saving && (existing ? editedExisting : !inbox && (amount > 0 || note.trim() !== '' || !!newPhoto));
  useDiscardGuard(dirty);

  // Switching between expense and income picks the most likely category of the new type.
  useEffect(() => {
    if (categories.some(category => category.id === categoryId)) return;
    setCategoryId((note && guessFromText(ranked, note) || ranked[0])?.id ?? '');
  }, [categories, categoryId, note, ranked]);

  useEffect(() => () => { if (newPhoto) URL.revokeObjectURL(newPhoto.url); }, [newPhoto]);

  const changeNote = (value: string) => {
    touched.current.note = true;
    setNote(value);
    // A note written before brings back the category it was filed under, until a category is picked by hand.
    const learned = touched.current.category ? undefined : categoryForNote(history, value);
    if (learned && store.get('category', learned)?.type === type) setCategoryId(learned);
  };

  const applySuggestion = (item: NoteSuggestion) => {
    touched.current.note = true;
    setNote(item.note);
    if (store.get('category', item.categoryId)?.type === type) pickCategory(item.categoryId);
    if (!amount) setAmount(item.amount);
    (document.activeElement as HTMLElement | null)?.blur();
  };

  const pickCategory = (id: string) => {
    touched.current.category = true;
    setCategoryId(id);
  };

  // Only the latest scan may fill the form: another photo can be picked while one is being read.
  const scanRun = useRef(0);
  const runScan = async (image: Blob) => {
    const run = ++scanRun.current;
    setScan({progress: 0, message: t('Đang đọc số tiền…')});
    try {
      const reading = session.user.aiScan === false ? null : await readWithAi('/api/scan', {body: image});
      if (run !== scanRun.current) return;
      const result = reading ?? await readReceipt(image, progress => { if (run === scanRun.current) setScan({progress, message: t('Đang đọc số tiền…')}); });
      if (run !== scanRun.current) return;
      let options = categories;
      if (reading?.amount && !touched.current.type) {
        setType(reading.type);
        options = sortedCategories(store, reading.type);
      }
      if (result.amount && !touched.current.amount) setAmount(result.amount);
      if (result.date && !touched.current.date) setDay(result.date);
      if (result.time && !touched.current.date) setTime(result.time);
      if (result.note && !touched.current.note) setNote(result.note);
      const hint = `${result.note} ${reading?.counterparty ?? ''}`.trim();
      if (hint && !touched.current.category) {
        const guess = guessFromText(options, hint);
        if (guess) setCategoryId(guess.id);
      }
      setScan(result.amount ? null : {progress: 1, message: t('Chưa thấy số tiền. Nhập tay giúp mình nhé.')});
      if (!result.amount) setKeypad(true);
    } catch {
      if (run !== scanRun.current) return;
      setScan({progress: 1, message: t('Không đọc được ảnh. Có thể nhập tay.')});
      setKeypad(true);
    }
  };

  const choosePhoto = async (source: 'camera' | 'library') => {
    const file = await pickImage(source);
    if (!file) return;
    try {
      const prepared = await preparePhoto(file);
      setNewPhoto({...prepared, url: URL.createObjectURL(prepared.thumb)});
      setKeypad(false);
      if (!touched.current.amount) void runScan(prepared.full);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không mở được ảnh.'), 'error');
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (start && !started.current) {
      started.current = true;
      void choosePhoto(start);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const rescan = async () => {
    const blob = newPhoto?.full ?? (photoId ? await store.photoBlob(photoId) : null);
    if (!blob) return toast(t('Chưa tải được ảnh để đọc lại.'), 'error');
    touched.current.amount = false;
    touched.current.note = !!note;
    void runScan(blob);
  };

  const save = async () => {
    if (saving) return;
    if (!amount) {
      setKeypad(true);
      return toast(t('Nhập số tiền trước nhé.'), 'error');
    }
    if (!store.get('category', categoryId)) return toast(t('Chọn danh mục.'), 'error');
    if (!store.get('wallet', wallet)) return toast(t('Chọn ví.'), 'error');
    setSaving(true);
    try {
      let nextPhotoId = photoId;
      if (newPhoto) {
        nextPhotoId = uid();
        await store.addPhoto(nextPhotoId, newPhoto.full, newPhoto.thumb);
      }
      const entry: Entry = {
        id: existing?.id ?? inbox?.id ?? uid(), type, amount, categoryId, walletId: wallet, date: day, time, note: note.trim().slice(0, 300),
        createdBy: existing?.createdBy ?? inbox?.createdBy ?? store.user.id, createdAt: existing?.createdAt ?? Date.now(),
      };
      if (nextPhotoId) entry.photoId = nextPhotoId;
      if (existing?.recurringId) entry.recurringId = existing.recurringId;
      await store.commit([
        {kind: 'entry', id: entry.id, data: entry},
        ...(inbox ? [{kind: 'inbox' as const, id: inbox.id, data: null}] : []),
      ]);
      const old = initial.current?.photoId;
      if (old && old !== nextPhotoId) store.deletePhoto(old);
      const saved = existing ? t('Đã lưu thay đổi') : t('Đã ghi {amount}', {amount: money(amount)});
      const warning = budgetWarning(store, entry, initial.current);
      if (warning) toast(`${saved}\n${warning}`, 'warn');
      else toast(saved);
      close();
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không lưu được.'), 'error');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setSaving(true);
    close();
    await removeWithUndo([{kind: 'entry', id: existing.id}], t('Đã xóa giao dịch'), [existing.photoId]);
  };

  // A screenshot from the shortcut may repeat something already recorded.
  const duplicate = inbox ? findDuplicate(recentItems(store, inbox.id), amount, day, inbox.createdAt) : undefined;

  const preview = newPhoto?.url ?? store.photoUrl(photoId, 'thumb');
  const title = existing ? t('Sửa giao dịch') : inbox ? t('Phân loại ảnh') : type === 'income' ? t('Khoản thu mới') : t('Khoản chi mới');
  const addCategory = () => sheets.open(<CategoryEditor type={type} onSaved={pickCategory} />, {full: true});

  return (
    <div className="editor">
      <SheetHeader
        title={title}
        left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save} disabled={saving}>{t('Lưu')}</button>}
      />
      <div className="sheet-body editor-body" onClick={event => {
        if (!(event.target as HTMLElement).closest('.amount-display')) setKeypad(false);
      }}>
        <Segmented value={type} onChange={value => { touched.current.type = true; setType(value); }} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />

        <button type="button" className={`amount-display ${type === 'income' ? 'income' : 'expense'} ${keypad ? 'editing' : ''}`} onClick={() => setKeypad(true)}>
          <span className="amount-sign">{type === 'income' ? '+' : '−'}</span>
          <span className="amount-value" style={{'--len': formatNumber(amount).length} as React.CSSProperties}>{formatNumber(amount)}</span>
          <span className="amount-unit">{t('đ')}</span>
          {keypad && <span className="caret" />}
        </button>

        {duplicate && <DuplicateNotice item={duplicate} categories={store.list('category')} onDiscard={async () => {
          if (!inbox) return;
          setSaving(true);
          close();
          await removeWithUndo([{kind: 'inbox', id: inbox.id}], t('Đã bỏ ảnh'), [inbox.photoId]);
        }} />}

        <div className="photo-slot">
          {preview ? (
            <div className="photo-preview">
              <Photo src={preview} alt={t('Ảnh giao dịch')} />
              {scan && (
                <div className={`scan-status ${scan.progress < 1 ? 'busy' : ''}`}>
                  <ScanText size={16} /> {scan.message}{scan.progress > 0 && scan.progress < 1 && ` ${Math.round(scan.progress * 100)}%`}
                </div>
              )}
              <div className="photo-actions">
                <button type="button" onClick={rescan} aria-label={t('Đọc lại ảnh')}><RefreshCw size={18} /></button>
                <button type="button" onClick={() => choosePhoto('library')} aria-label={t('Đổi ảnh')}><ImagePlus size={18} /></button>
                <button type="button" onClick={() => { scanRun.current++; setNewPhoto(null); setPhotoId(undefined); setScan(null); }} aria-label={t('Bỏ ảnh')}><X size={18} /></button>
              </div>
            </div>
          ) : (
            <div className="photo-pick compact">
              <button type="button" onClick={() => choosePhoto('camera')}><Camera size={19} /> {t('Chụp ảnh')}</button>
              <button type="button" onClick={() => choosePhoto('library')}><ImagePlus size={19} /> {t('Thư viện')}</button>
            </div>
          )}
        </div>

        <label className="field">
          <span className="field-label">{t('Ghi chú')}</span>
          <input value={note} maxLength={300} placeholder={t('VD: Ăn trưa với team')} enterKeyHint="done"
            onFocus={() => { setKeypad(false); setNoteFocus(true); }} onBlur={() => setTimeout(() => setNoteFocus(false), 150)}
            onChange={event => changeNote(event.target.value)} />
        </label>
        {suggestions.length > 0 && (
          <div className="note-suggestions" role="listbox" aria-label={t('Ghi chú đã dùng')}>
            {suggestions.map(item => {
              const category = store.get('category', item.categoryId);
              return (
                <button key={item.note} type="button" role="option" aria-selected={false} onMouseDown={event => event.preventDefault()} onClick={() => applySuggestion(item)}>
                  <span className="note-suggestion-emoji" aria-hidden>{category?.emoji ?? '•'}</span>
                  <span className="note-suggestion-text">{item.note}</span>
                  <span className="note-suggestion-amount">{money(item.amount)}</span>
                </button>
              );
            })}
          </div>
        )}

        <section className="editor-section">
          <h3>{t('Danh mục')}</h3>
          <div className="category-grid">
            {categories.map(category => (
              <button key={category.id} type="button" className={`category-cell ${category.id === categoryId ? 'selected' : ''}`}
                style={{'--c': category.color} as React.CSSProperties} onClick={() => pickCategory(category.id)}>
                <CategoryIcon category={category} size={46} photoUrl={store.photoUrl(category.stickerPhotoId)} />
                <span>{category.name}</span>
              </button>
            ))}
            <button type="button" className="category-cell add" onClick={addCategory}>
              <span className="category-icon dashed" style={{width: 46, height: 46}}><Plus size={22} /></span>
              <span>{t('Thêm')}</span>
            </button>
          </div>
        </section>

        <section className="editor-section">
          <h3>{t('Ví')}</h3>
          <WalletChips wallets={wallets} value={wallet} onChange={setWallet} allLabel="" />
        </section>

        <div className="form-row">
          <label className="field compact">
            <span className="field-label">{t('Ngày')}</span>
            <input type="date" value={day} required onChange={event => { touched.current.date = true; if (event.target.value) setDay(event.target.value); }} />
          </label>
          <label className="field compact">
            <span className="field-label">{t('Giờ')}</span>
            <input type="time" value={time} onChange={event => { touched.current.date = true; setTime(event.target.value); }} />
          </label>
        </div>

        {existing && (
          <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa giao dịch')}</button>
        )}
        <div className="keypad-spacer" style={{height: keypad ? 'var(--dock-space, 330px)' : 24}} />
      </div>

      {keypad && (
        <Keypad value={amount} onChange={value => { touched.current.amount = true; setAmount(value); }} onDone={save} amounts={quick}
          doneLabel={amount ? t('Lưu {amount}', {amount: money(amount)}) : t('Lưu')} />
      )}
    </div>
  );
}
