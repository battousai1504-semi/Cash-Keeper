import {useState} from 'react';
import {ArrowDown, ArrowUp, ImagePlus, Merge, Trash2} from 'lucide-react';
import type {Category, EntryType} from '../../shared/types';
import {useStore, sortedCategories, uid} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets, useRequestClose, useDiscardGuard, useChanged} from '../components/Sheet';
import {CategoryIcon, Field, Segmented, useConfirm, useToast} from '../components/ui';
import {PALETTE, STICKERS} from '../components/glyphs';
import {pickImage, preparePhoto} from '../lib/image';
import {t} from '../i18n';

export function CategoryEditor({categoryId, type: initialType = 'expense', onSaved}: {categoryId?: string; type?: EntryType; onSaved?: (id: string) => void}) {
  const store = useStore();
  const close = useCloseSheet();
  const toast = useToast();
  const confirm = useConfirm();
  const sheets = useSheets();
  const existing = store.get('category', categoryId);
  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<EntryType>(existing?.type ?? initialType);
  const [emoji, setEmoji] = useState(existing?.emoji ?? '✨');
  const [color, setColor] = useState(existing?.color ?? PALETTE[0]);
  const [sticker, setSticker] = useState<{id?: string; full?: Blob; thumb?: Blob; url?: string}>({id: existing?.stickerPhotoId});

  const cancel = useRequestClose();
  useDiscardGuard(useChanged([name, type, emoji, color, sticker.id, sticker.url]));
  const used = existing && store.list('entry').some(entry => entry.categoryId === existing.id);
  const preview: Category = {id: 'preview', name, type, emoji, color};

  const pickSticker = async () => {
    const file = await pickImage('library');
    if (!file) return;
    const prepared = await preparePhoto(file);
    setSticker({full: prepared.thumb, thumb: prepared.thumb, url: URL.createObjectURL(prepared.thumb)});
  };

  const save = async () => {
    const clean = name.trim();
    if (!clean) return toast(t('Nhập tên danh mục.'), 'error');
    if (store.list('category').some(category => category.id !== existing?.id && category.type === type && category.name.toLowerCase() === clean.toLowerCase())) {
      return toast(t('Tên danh mục đã có.'), 'error');
    }
    if (existing && used && existing.type !== type) return toast(t('Danh mục đã có giao dịch nên không đổi loại được.'), 'error');
    let stickerPhotoId = sticker.id;
    if (sticker.full && sticker.thumb) {
      stickerPhotoId = uid();
      await store.addPhoto(stickerPhotoId, sticker.full, sticker.thumb);
    }
    const category: Category = {
      id: existing?.id ?? uid(), name: clean, type, emoji, color,
      order: existing?.order ?? sortedCategories(store, type).length,
    };
    if (stickerPhotoId) category.stickerPhotoId = stickerPhotoId;
    await store.put('category', category);
    onSaved?.(category.id);
    toast(t('Đã lưu danh mục'));
    close();
  };

  const remove = async () => {
    if (!existing) return;
    if (used || store.list('recurring').some(rule => rule.categoryId === existing.id)) {
      return toast(t('Danh mục đang có giao dịch. Dùng “Gộp vào danh mục khác” để chuyển giao dịch rồi xóa.'), 'error');
    }
    if (sortedCategories(store, existing.type).length <= 1) return toast(t('Cần giữ ít nhất một danh mục.'), 'error');
    if (!await confirm(t('Xóa danh mục?'), t('“{name}” sẽ bị xóa.', {name: existing.name}))) return;
    await store.commit([
      {kind: 'category', id: existing.id, data: null},
      ...store.list('budget').filter(budget => budget.categoryId === existing.id).map(budget => ({kind: 'budget' as const, id: budget.id, data: null})),
    ]);
    close();
  };

  return (
    <div className="editor">
      <SheetHeader title={existing ? t('Sửa danh mục') : t('Danh mục mới')}
        left={<button type="button" className="text-btn" onClick={cancel}>{t('Hủy')}</button>}
        right={<button type="button" className="text-btn strong" onClick={save}>{t('Lưu')}</button>} />
      <div className="sheet-body">
        <div className="category-hero">
          <CategoryIcon category={preview} size={84} photoUrl={sticker.url ?? store.photoUrl(sticker.id)} />
          <button type="button" className="text-btn" onClick={pickSticker}><ImagePlus size={16} /> {t('Dùng ảnh làm sticker')}</button>
          {(sticker.url || sticker.id) && <button type="button" className="text-btn muted" onClick={() => setSticker({})}>{t('Bỏ ảnh sticker')}</button>}
        </div>
        <Segmented value={type} onChange={setType} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        <Field label={t('Tên danh mục')}><input value={name} maxLength={40} placeholder={t('VD: Ăn sáng')} onChange={event => setName(event.target.value)} /></Field>
        <section className="editor-section">
          <h3>Sticker</h3>
          <div className="emoji-grid">
            {STICKERS.map(item => (
              <button key={item} type="button" className={item === emoji ? 'selected' : ''} onClick={() => setEmoji(item)}>{item}</button>
            ))}
          </div>
        </section>
        <section className="editor-section">
          <h3>{t('Màu')}</h3>
          <div className="color-grid">
            {PALETTE.map(item => (
              <button key={item} type="button" aria-label={item} className={item === color ? 'selected' : ''} style={{background: item}} onClick={() => setColor(item)} />
            ))}
          </div>
        </section>
        {existing && sortedCategories(store, existing.type).length > 1 && (
          <button type="button" className="btn soft" onClick={() => sheets.open(<MergePicker sourceId={existing.id} onMerged={close} />, {full: true})}>
            <Merge size={18} /> {t('Gộp vào danh mục khác')}
          </button>
        )}
        {existing && <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa danh mục')}</button>}
      </div>
    </div>
  );
}

/** Moves every transaction, recurring rule and limit of one category into another, then removes it. */
function MergePicker({sourceId, onMerged}: {sourceId: string; onMerged: () => void}) {
  const store = useStore();
  const close = useCloseSheet();
  const confirm = useConfirm();
  const toast = useToast();
  const source = store.get('category', sourceId);
  if (!source) return null;
  const targets = sortedCategories(store, source.type).filter(category => category.id !== sourceId);
  const entries = store.list('entry').filter(entry => entry.categoryId === sourceId);
  const merge = async (targetId: string) => {
    const target = store.get('category', targetId);
    if (!target) return;
    const ok = await confirm(t('Gộp vào “{name}”?', {name: target.name}),
      t('{n} giao dịch của “{from}” sẽ chuyển sang “{to}”, kể cả giao dịch định kỳ. Hạn mức riêng của “{from}” bị xóa, sau đó “{from}” bị xóa.', {n: entries.length, from: source.name, to: target.name}),
      t('Gộp'));
    if (!ok) return;
    await store.commit([
      ...entries.map(entry => ({kind: 'entry' as const, id: entry.id, data: {...store.data.entry.get(entry.id)!, categoryId: targetId}})),
      ...store.list('recurring').filter(rule => rule.categoryId === sourceId)
        .map(rule => ({kind: 'recurring' as const, id: rule.id, data: {...rule, categoryId: targetId}})),
      ...store.list('budget').filter(budget => budget.categoryId === sourceId).map(budget => ({kind: 'budget' as const, id: budget.id, data: null})),
      {kind: 'category', id: sourceId, data: null},
    ]);
    toast(t('Đã gộp {n} giao dịch vào {name}', {n: entries.length, name: target.name}));
    close();
    onMerged();
  };
  return (
    <div className="editor">
      <SheetHeader title={t('Gộp “{name}” vào…', {name: source.name})} subtitle={t('{n} giao dịch sẽ được chuyển', {n: entries.length})}
        left={<button type="button" className="text-btn" onClick={close}>{t('Hủy')}</button>} />
      <div className="sheet-body">
        <div className="category-grid roomy">
          {targets.map(category => (
            <button key={category.id} type="button" className="category-cell" onClick={() => merge(category.id)}>
              <CategoryIcon category={category} size={52} photoUrl={store.photoUrl(category.stickerPhotoId)} />
              <span>{category.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CategoriesSheet() {
  const store = useStore();
  const sheets = useSheets();
  const [type, setType] = useState<EntryType>('expense');
  const [sorting, setSorting] = useState(false);
  const close = useCloseSheet();
  const categories = sortedCategories(store, type);
  const move = (index: number, step: number) => {
    const next = [...categories];
    const [item] = next.splice(index, 1);
    next.splice(index + step, 0, item);
    void store.commit(next.map((category, order) => ({category, order})).filter(({category, order}) => category.order !== order)
      .map(({category, order}) => ({kind: 'category' as const, id: category.id, data: {...store.data.category.get(category.id)!, order}})));
  };
  return (
    <div className="editor">
      <SheetHeader title={t('Danh mục')}
        left={<button type="button" className="text-btn" onClick={() => setSorting(!sorting)}>{sorting ? t('Xong') : t('Sắp xếp')}</button>}
        right={<button type="button" className="text-btn strong" onClick={close}>{t('Đóng')}</button>} />
      <div className="sheet-body">
        <Segmented value={type} onChange={setType} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        {sorting ? (
          <>
            <p className="muted small">{t('Thứ tự này dùng cho lưới danh mục khi ghi giao dịch.')}</p>
            <div className="card list reorder-list">
              {categories.map((category, index) => (
                <div key={category.id} className="reorder-row">
                  <CategoryIcon category={category} size={36} photoUrl={store.photoUrl(category.stickerPhotoId)} />
                  <span>{category.name}</span>
                  <button type="button" className="round-btn small" aria-label={t('Lên trên')} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={18} /></button>
                  <button type="button" className="round-btn small" aria-label={t('Xuống dưới')} disabled={index === categories.length - 1} onClick={() => move(index, 1)}><ArrowDown size={18} /></button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="category-grid roomy">
            {categories.map(category => (
              <button key={category.id} type="button" className="category-cell" onClick={() => sheets.open(<CategoryEditor categoryId={category.id} />, {full: true})}>
                <CategoryIcon category={category} size={52} photoUrl={store.photoUrl(category.stickerPhotoId)} />
                <span>{category.name}</span>
              </button>
            ))}
            <button type="button" className="category-cell add" onClick={() => sheets.open(<CategoryEditor type={type} />, {full: true})}>
              <span className="category-icon dashed" style={{width: 52, height: 52}}>＋</span>
              <span>{t('Thêm')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
