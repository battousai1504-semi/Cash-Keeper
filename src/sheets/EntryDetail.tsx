import {useState} from 'react';
import {ChevronLeft, ChevronRight, Pencil, Repeat, Share, Trash2, X} from 'lucide-react';
import {money} from '../../shared/money';
import {longDayLabel} from '../lib/format';
import {useStore} from '../store/hooks';
import {useCloseSheet, useSheets} from '../components/Sheet';
import {useConfirm, useToast} from '../components/ui';
import {WalletGlyph} from '../components/glyphs';
import {Photo} from '../components/Photo';
import {shareEntry} from '../lib/share';
import {EntrySheet} from './EntrySheet';
import {t} from '../i18n';

/** Transaction details. `ids` lets the user swipe through neighbouring entries, like a photo viewer. */
export function EntryDetail({id, ids}: {id: string; ids?: string[]}) {
  const store = useStore();
  const close = useCloseSheet();
  const sheets = useSheets();
  const toast = useToast();
  const confirm = useConfirm();
  const [currentId, setCurrentId] = useState(id);
  const [zoom, setZoom] = useState(false);
  const entry = store.get('entry', currentId);
  if (!entry) {
    return <div className="sheet-body"><p className="muted center">{t('Giao dịch không còn trong sổ.')}</p></div>;
  }
  const category = store.get('category', entry.categoryId);
  const wallet = store.get('wallet', entry.walletId);
  const list = ids?.filter(item => store.get('entry', item)) ?? [];
  const index = list.indexOf(entry.id);
  const go = (step: number) => setCurrentId(list[(index + step + list.length) % list.length]);
  const photo = store.photoUrl(entry.photoId, 'full');

  const remove = async () => {
    if (!await confirm(t('Xóa giao dịch?'), t('Giao dịch và ảnh đính kèm sẽ bị xóa khỏi sổ.'))) return;
    await store.remove('entry', entry.id);
    store.deletePhoto(entry.photoId);
    toast(t('Đã xóa giao dịch'));
    close();
  };
  const share = async () => {
    try {
      await shareEntry(entry, category, entry.photoId ? await store.photoBlob(entry.photoId) : null);
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không chia sẻ được.'), 'error');
    }
  };

  return (
    <div className="detail">
      <div className={`detail-hero ${photo ? 'has-photo' : ''}`} style={{'--c': category?.color ?? '#8E8E93'} as React.CSSProperties}>
        {photo ? <button type="button" className="detail-photo" onClick={() => setZoom(true)}><Photo src={photo} alt={t('Ảnh giao dịch')} /></button>
          : <span className="detail-emoji">{category?.emoji ?? '✨'}</span>}
        <button type="button" className="round-btn detail-close" aria-label={t('Đóng')} onClick={close}><X size={20} /></button>
        {list.length > 1 && index >= 0 && (
          <div className="detail-nav">
            <button type="button" className="round-btn" aria-label={t('Giao dịch trước')} onClick={() => go(-1)}><ChevronLeft size={20} /></button>
            <span>{index + 1} / {list.length}</span>
            <button type="button" className="round-btn" aria-label={t('Giao dịch sau')} onClick={() => go(1)}><ChevronRight size={20} /></button>
          </div>
        )}
      </div>
      <div className="sheet-body detail-body">
        <span className="category-pill" style={{'--c': category?.color ?? '#8E8E93'} as React.CSSProperties}>{category?.emoji} {category?.name ?? t('Khác')}</span>
        <strong className={`detail-amount ${entry.type}`}>{money(entry.amount, entry.type === 'income' ? '+' : '-')}</strong>
        {entry.note && <p className="detail-note">{entry.note}</p>}
        <div className="inset-list">
          <div className="inset-row"><span>{t('Thời gian')}</span><strong>{longDayLabel(entry.date)}{entry.time && ` · ${entry.time}`}</strong></div>
          <div className="inset-row"><span>{t('Ví')}</span><strong className="with-icon">{wallet && <WalletGlyph icon={wallet.icon} size={16} />}{wallet?.name ?? '—'}</strong></div>
          {entry.recurringId && <div className="inset-row"><span>{t('Nguồn')}</span><strong className="with-icon"><Repeat size={16} /> {t('Giao dịch định kỳ')}</strong></div>}
        </div>
        <div className="button-row">
          <button type="button" className="btn primary" onClick={() => { close(); sheets.open(<EntrySheet entryId={entry.id} />, {full: true}); }}><Pencil size={18} /> {t('Chỉnh sửa')}</button>
          <button type="button" className="btn soft" onClick={share}><Share size={18} /> {t('Chia sẻ')}</button>
        </div>
        <button type="button" className="danger-row" onClick={remove}><Trash2 size={18} /> {t('Xóa giao dịch')}</button>
      </div>
      {zoom && photo && (
        <div className="photo-zoom" onClick={() => setZoom(false)} role="dialog" aria-label={t('Ảnh giao dịch')}>
          <img src={photo} alt={t('Ảnh giao dịch')} />
          <button type="button" className="round-btn" aria-label={t('Đóng ảnh')}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
