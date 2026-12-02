import {useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, Images, Search as SearchIcon, X} from 'lucide-react';
import type {EntryType} from '../../shared/types';
import {dateKey, shiftMonth} from '../../shared/dates';
import {monthLabel} from '../lib/format';
import {money} from '../../shared/money';
import {filterEntries, sortedWallets, totals, useStore} from '../store/hooks';
import {SheetHeader, useCloseSheet} from '../components/Sheet';
import {Empty, Segmented, WalletChips} from '../components/ui';
import {GroupedEntries, PhotoCard} from '../components/entries';
import {t} from '../i18n';

export function GallerySheet({month: initialMonth, walletId = ''}: {month?: string; walletId?: string}) {
  const store = useStore();
  const close = useCloseSheet();
  const [month, setMonth] = useState(initialMonth ?? dateKey().slice(0, 7));
  const entries = filterEntries(store, {month, walletId}).filter(entry => entry.photoId);
  const ids = entries.map(entry => entry.id);
  return (
    <div className="editor">
      <SheetHeader title={t('Ảnh')} subtitle={t('{n} ảnh', {n: entries.length})}
        left={<button type="button" className="round-btn" aria-label={t('Đóng')} onClick={close}><X size={20} /></button>} />
      <div className="sheet-body">
        <div className="period-nav">
          <button type="button" className="round-btn" aria-label={t('Tháng trước')} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={20} /></button>
          <strong>{monthLabel(month)}</strong>
          <button type="button" className="round-btn" aria-label={t('Tháng sau')} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={20} /></button>
        </div>
        {entries.length ? (
          <div className="gallery-grid">
            {entries.map(entry => <PhotoCard key={entry.id} store={store} entry={entry} ids={ids} showDate />)}
          </div>
        ) : <Empty icon={<Images size={28} />} title={t('Chưa có ảnh trong tháng này')} text={t('Chụp hóa đơn hoặc món ăn khi ghi chi tiêu để xem lại ở đây.')} />}
      </div>
    </div>
  );
}

export function SearchSheet({categoryId: initialCategory = '', month, type: initialType = ''}: {categoryId?: string; month?: string; type?: EntryType | ''}) {
  const store = useStore();
  const close = useCloseSheet();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<EntryType | ''>(initialType);
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState(initialCategory);
  const entries = useMemo(() => filterEntries(store, {search: query, type: type || undefined, walletId, categoryId, month}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, query, type, walletId, categoryId, month]);
  const sum = totals(entries);
  const category = store.get('category', categoryId);
  return (
    <div className="editor">
      <SheetHeader title={category ? `${category.emoji} ${category.name}` : t('Tìm giao dịch')} subtitle={month ? monthLabel(month) : undefined}
        right={<button type="button" className="text-btn strong" onClick={close}>{t('Xong')}</button>} />
      <div className="sheet-body">
        <label className="search-box">
          <SearchIcon size={18} />
          <input type="search" value={query} placeholder={t('Ghi chú, số tiền, danh mục')} autoFocus={!initialCategory} onChange={event => setQuery(event.target.value)} />
          {query && <button type="button" aria-label={t('Xóa tìm kiếm')} onClick={() => setQuery('')}><X size={16} /></button>}
        </label>
        <Segmented value={type} onChange={setType} size="small" options={[['', t('Tất cả')], ['expense', t('Khoản chi')], ['income', t('Khoản thu')]]} />
        <WalletChips wallets={sortedWallets(store)} value={walletId} onChange={setWalletId} />
        {category && <button type="button" className="chip active" onClick={() => setCategoryId('')}>{category.name} <X size={14} /></button>}
        <p className="muted small">{t('{n} giao dịch · Chi {expense} · Thu {income}', {n: entries.length, expense: money(sum.expense), income: money(sum.income)})}</p>
        {entries.length ? <GroupedEntries store={store} entries={entries.slice(0, 300)} /> : <Empty title={t('Không tìm thấy giao dịch')} />}
      </div>
    </div>
  );
}
