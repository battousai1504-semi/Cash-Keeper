import {Inbox as InboxIcon, Trash2} from 'lucide-react';
import {money} from '../../shared/money';
import {longDayLabel} from '../lib/format';
import {useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet, useSheets} from '../components/Sheet';
import {Empty, useConfirm} from '../components/ui';
import {Photo} from '../components/Photo';
import {EntrySheet} from './EntrySheet';
import {t} from '../i18n';

/** Screenshots sent by the iOS shortcut that nobody has classified yet. */
export function InboxSheet() {
  const store = useStore();
  const close = useCloseSheet();
  const sheets = useSheets();
  const confirm = useConfirm();
  const items = [...store.list('inbox')].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div className="editor">
      <SheetHeader title={t('Chờ phân loại')} subtitle={t('{n} ảnh từ phím tắt', {n: items.length})} right={<button type="button" className="text-btn strong" onClick={close}>{t('Xong')}</button>} />
      <div className="sheet-body">
        {items.length ? (
          <div className="card list">
            {items.map(item => (
              <div key={item.id} className="inbox-row">
                <button type="button" className="inbox-main" onClick={() => sheets.open(<EntrySheet inboxId={item.id} />, {full: true})}>
                  <span className="entry-thumb"><Photo src={store.photoUrl(item.photoId, 'thumb')} /></span>
                  <span className="entry-copy">
                    <strong>{item.amount ? money(item.amount) : t('Chưa rõ số tiền')}</strong>
                    <span>{item.note || t('Không có nội dung')} · {longDayLabel(item.date || new Date(item.createdAt).toISOString().slice(0, 10))}</span>
                  </span>
                </button>
                <button type="button" className="round-btn" aria-label={t('Bỏ ảnh này')} onClick={async () => {
                  if (!await confirm(t('Bỏ ảnh này?'), t('Ảnh sẽ bị xóa và không ghi vào sổ.'))) return;
                  await store.remove('inbox', item.id);
                  store.deletePhoto(item.photoId);
                }}><Trash2 size={18} /></button>
              </div>
            ))}
          </div>
        ) : <Empty icon={<InboxIcon size={28} />} title={t('Không có ảnh chờ')} text={t('Ảnh chụp qua phím tắt sẽ hiện ở đây nếu chưa chọn danh mục.')} />}
      </div>
    </div>
  );
}
