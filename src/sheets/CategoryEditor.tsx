import {useState} from 'react';
import {ImagePlus, Trash2} from 'lucide-react';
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
      return toast(t('Danh mục đang có giao dịch. Hãy chuyển giao dịch sang danh mục khác trước.'), 'error');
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
        {existing && <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa danh mục')}</button>}
      </div>
    </div>
  );
}

export function CategoriesSheet() {
  const store = useStore();
  const sheets = useSheets();
  const [type, setType] = useState<EntryType>('expense');
  const close = useCloseSheet();
  return (
    <div className="editor">
      <SheetHeader title={t('Danh mục')} right={<button type="button" className="text-btn strong" onClick={close}>{t('Xong')}</button>} />
      <div className="sheet-body">
        <Segmented value={type} onChange={setType} options={[['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        <div className="category-grid roomy">
          {sortedCategories(store, type).map(category => (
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
      </div>
    </div>
  );
}

