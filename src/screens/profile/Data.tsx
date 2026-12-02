import {useState} from 'react';
import {Download, FileSpreadsheet, Upload} from 'lucide-react';
import type {Kind, Wallet} from '../../../shared/types';
import {KINDS} from '../../../shared/types';
import {dateKey} from '../../../shared/dates';
import {validRecord} from '../../../shared/validate';
import {fold} from '../../../shared/receipt';
import {useStore, uid, sortEntries} from '../../store/hooks';
import type {Change, Store} from '../../store/store';
import {useToast} from '../../components/ui';
import {buildWorkbook, type Cell} from '../../lib/xlsx';
import {download} from '../../lib/share';
import {dataUrlToBlob, preparePhoto} from '../../lib/image';
import {t} from '../../i18n';

export async function exportExcel(store: Store) {
  const rows: Cell[][] = [[t('Ngày'), t('Giờ'), t('Loại'), t('Danh mục'), t('Ví'), t('Ghi chú'), t('Số tiền (VND)'), t('Ví nhận')]];
  for (const entry of sortEntries([...store.list('entry')])) {
    rows.push([entry.date, entry.time, entry.type === 'income' ? t('Thu') : t('Chi'), store.get('category', entry.categoryId)?.name ?? '',
      store.get('wallet', entry.walletId)?.name ?? '', entry.note, entry.type === 'income' ? entry.amount : -entry.amount, '']);
  }
  for (const transfer of store.list('transfer')) {
    rows.push([transfer.date, transfer.time, t('Chuyển ví'), '', store.get('wallet', transfer.from)?.name ?? '', transfer.note, transfer.amount,
      store.get('wallet', transfer.to)?.name ?? '']);
  }
  download(buildWorkbook(rows) as BlobPart, `cashkeeper-${dateKey()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

function backup(store: Store) {
  const records = Object.fromEntries(KINDS.filter(kind => kind !== 'inbox').map(kind => [kind, store.list(kind)]));
  download(JSON.stringify({app: 'cashkeeper', version: 2, exportedAt: new Date().toISOString(), book: store.book?.name, records}),
    `cashkeeper-sao-luu-${dateKey()}.json`, 'application/json');
}

const cleanId = (value: unknown) => String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || uid();
const hex = (value: unknown, fallback: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
type Legacy = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Converts a backup from the previous version of the app (data stored only on the phone). */
async function legacyChanges(store: Store, state: Legacy, progress: (text: string) => void): Promise<Change[]> {
  const changes: Change[] = [];
  const walletMap = new Map<string, string>(), categoryMap = new Map<string, string>();
  for (const wallet of state.wallets ?? []) {
    const match = store.list('wallet').find(item => fold(item.name) === fold(String(wallet.name)));
    if (match) { walletMap.set(wallet.id, match.id); continue; }
    const id = cleanId(wallet.id);
    walletMap.set(wallet.id, id);
    const icon = wallet.emoji === '🏦' ? 'bank' : wallet.emoji === '💵' ? 'cash' : wallet.emoji === '💳' ? 'card' : 'wallet';
    changes.push({kind: 'wallet', id, data: {id, name: String(wallet.name).slice(0, 60), icon, color: '#2F8BFF', opening: Number(wallet.opening) || 0} satisfies Wallet});
  }
  for (const category of state.categories ?? []) {
    const match = store.list('category').find(item => item.type === category.type && fold(item.name) === fold(String(category.name)));
    if (match) { categoryMap.set(category.id, match.id); continue; }
    const id = cleanId(category.id);
    categoryMap.set(category.id, id);
    changes.push({kind: 'category', id, data: {id, name: String(category.name).slice(0, 40), type: category.type, emoji: category.emoji || '✨', color: hex(category.color, '#8E8E93')}});
  }
  const entries = (state.entries ?? []).filter((entry: Legacy) => !entry.demo);
  let done = 0;
  for (const entry of entries) {
    progress(t('Đang chuyển giao dịch {done}/{total}…', {done: ++done, total: entries.length}));
    const id = cleanId(entry.id);
    const data: Legacy = {
      id, type: entry.type, amount: entry.amount, categoryId: categoryMap.get(entry.categoryId) ?? entry.categoryId,
      walletId: walletMap.get(entry.walletId) ?? entry.walletId, date: entry.date, time: entry.time || '', note: String(entry.note ?? '').slice(0, 300),
      createdBy: store.user.id, createdAt: Number(entry.created) || Date.now(),
    };
    if (typeof entry.image === 'string' && entry.image.startsWith('data:image/')) {
      try {
        const photo = await preparePhoto(dataUrlToBlob(entry.image));
        data.photoId = uid();
        await store.addPhoto(data.photoId, photo.full, photo.thumb);
      } catch { /* keep the entry without its photo */ }
    }
    changes.push({kind: 'entry', id, data});
  }
  for (const transfer of state.transfers ?? []) {
    const id = cleanId(transfer.id);
    changes.push({kind: 'transfer', id, data: {id, from: walletMap.get(transfer.from) ?? transfer.from, to: walletMap.get(transfer.to) ?? transfer.to,
      amount: transfer.amount, date: transfer.date, time: '', note: String(transfer.note ?? ''), createdBy: store.user.id, createdAt: Date.now()}});
  }
  for (const budget of state.budgets ?? []) {
    const id = cleanId(budget.id);
    changes.push({kind: 'budget', id, data: {id, month: budget.month, categoryId: budget.categoryId ? categoryMap.get(budget.categoryId) ?? '' : '', amount: budget.amount}});
  }
  const extras = state.extras ?? {};
  const movements = (list: Legacy[] = []) => list.map(item => ({id: uid(), amount: item.amount, date: item.date, note: String(item.note ?? '')}));
  for (const item of extras.savings ?? []) {
    const id = cleanId(item.id);
    changes.push({kind: 'saving', id, data: {id, name: item.name, emoji: '🐷', target: item.target, due: item.due || '', deposits: movements(item.deposits)}});
  }
  for (const item of extras.debts ?? []) {
    const id = cleanId(item.id);
    changes.push({kind: 'debt', id, data: {id, name: item.name, direction: item.direction, amount: item.amount, date: item.payments?.[0]?.date ?? dateKey(),
      due: item.due || '', note: '', payments: movements(item.payments)}});
  }
  for (const item of extras.recurring ?? []) {
    const id = cleanId(item.id);
    const categoryId = categoryMap.get(item.categoryId) ?? item.categoryId;
    const type = (state.categories ?? []).find((category: Legacy) => category.id === item.categoryId)?.type ?? 'expense';
    changes.push({kind: 'recurring', id, data: {id, name: item.name, type, amount: item.amount, categoryId, walletId: walletMap.get(item.walletId) ?? item.walletId,
      cadence: item.cadence, startDate: item.startDate, nextDate: item.nextDate, active: !!item.active}});
  }
  for (const item of extras.investments ?? []) {
    const id = cleanId(item.id);
    changes.push({kind: 'investment', id, data: {id, name: item.name, asset: item.asset, quantity: item.quantity, cost: item.cost, price: item.price}});
  }
  return changes;
}

async function restore(store: Store, file: File, progress: (text: string) => void): Promise<number> {
  if (file.size > 400 * 1024 * 1024) throw new Error(t('Tệp sao lưu quá lớn.'));
  let parsed: Legacy;
  try { parsed = JSON.parse(await file.text()); } catch { throw new Error(t('Tệp này không đọc được.')); }
  if (parsed?.app !== 'cashkeeper' && parsed?.app !== 'so-tieu') throw new Error(t('Đây không phải tệp sao lưu CashKeeper.'));
  let changes: Change[];
  if (parsed.version === 2 && parsed.records) {
    changes = KINDS.filter(kind => kind !== 'inbox').flatMap(kind => (parsed.records[kind] ?? []).map((data: {id: string}) => ({kind, id: data.id, data})));
  } else if (parsed.state?.version === 1) {
    changes = await legacyChanges(store, parsed.state, progress);
  } else {
    throw new Error(t('Phiên bản sao lưu không được hỗ trợ.'));
  }
  const valid = changes.filter(change => validRecord(change.kind as Kind, change.id, change.data));
  for (let index = 0; index < valid.length; index += 250) {
    progress(t('Đang lưu {done}/{total}…', {done: Math.min(valid.length, index + 250), total: valid.length}));
    await store.commit(valid.slice(index, index + 250));
  }
  return valid.length;
}

export function DataPage() {
  const store = useStore();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const counts = {entries: store.list('entry').length, photos: store.list('entry').filter(entry => entry.photoId).length};
  return (
    <div className="stack">
      <p className="muted">{t('Sổ đã tự đồng bộ lên máy chủ, nên đổi điện thoại chỉ cần đăng nhập lại. Sao lưu là bản dự phòng thêm, lưu trên máy bạn.')}</p>
      <div className="card stats-line"><span>{t('{n} giao dịch', {n: counts.entries})}</span><span>{t('{n} ảnh', {n: counts.photos})}</span><span>{t('{n} ví', {n: store.list('wallet').length})}</span></div>
      <div className="settings-group">
        <button type="button" className="settings-row" onClick={() => exportExcel(store).then(() => toast(t('Đã tạo file Excel')))}>
          <span className="settings-icon" style={{background: '#1FA347'}}><FileSpreadsheet size={18} /></span><span className="settings-title">{t('Xuất Excel')}</span>
        </button>
        <button type="button" className="settings-row" onClick={() => { backup(store); toast(t('Đã tạo bản sao lưu')); }}>
          <span className="settings-icon" style={{background: '#0A84FF'}}><Download size={18} /></span><span className="settings-title">{t('Tải bản sao lưu (.json)')}</span>
        </button>
        <label className="settings-row">
          <span className="settings-icon" style={{background: '#FF9F0A'}}><Upload size={18} /></span><span className="settings-title">{t('Khôi phục từ tệp')}</span>
          <input type="file" accept=".json,application/json" hidden onChange={async event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              const count = await restore(store, file, setStatus);
              setStatus('');
              toast(t('Đã nhập {n} mục', {n: count}));
            } catch (error) {
              setStatus('');
              toast(error instanceof Error ? error.message : t('Không khôi phục được.'), 'error');
            }
          }} />
        </label>
      </div>
      {status && <p className="muted small">{status}</p>}
      <p className="muted small">{t('Khôi phục sẽ thêm hoặc cập nhật dữ liệu trong tệp vào sổ hiện tại, không xóa dữ liệu đang có. Nhập được cả tệp sao lưu của bản cũ (Sổ Tiêu), kèm ảnh.')}</p>
    </div>
  );
}
