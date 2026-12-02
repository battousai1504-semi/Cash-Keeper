import type {Entry} from '../../shared/types';
import {money} from '../../shared/money';
import {longDayLabel} from '../lib/format';
import type {Store} from '../store/store';
import {useSheets} from './Sheet';
import {CategoryIcon} from './ui';
import {Photo} from './Photo';
import {EntryDetail} from '../sheets/EntryDetail';
import {t} from '../i18n';

/** Photo-first card used in day view and galleries: category tag on top, amount at the bottom. */
export function PhotoCard({store, entry, ids, showDate}: {store: Store; entry: Entry; ids: string[]; showDate?: boolean}) {
  const sheets = useSheets();
  const category = store.get('category', entry.categoryId);
  const color = category?.color ?? '#8E8E93';
  const photo = store.photoUrl(entry.photoId, 'thumb');
  return (
    <button type="button" className={`photo-card ${photo ? '' : 'no-photo'}`} style={{'--c': color} as React.CSSProperties}
      onClick={() => sheets.open(<EntryDetail id={entry.id} ids={ids} />, {full: true})}>
      {photo ? <Photo src={photo} /> : <span className="photo-card-emoji">{category?.emoji ?? '✨'}</span>}
      <span className="photo-card-tag">{category?.name ?? t('Khác')}</span>
      <span className="photo-card-amount">
        {showDate && <small>{entry.date.slice(8)}/{entry.date.slice(5, 7)}</small>}
        {money(entry.amount, entry.type === 'income' ? '+' : '-')}
      </span>
    </button>
  );
}

export function EntryRow({store, entry, ids}: {store: Store; entry: Entry; ids?: string[]}) {
  const sheets = useSheets();
  const category = store.get('category', entry.categoryId);
  const wallet = store.get('wallet', entry.walletId);
  const photo = store.photoUrl(entry.photoId, 'thumb');
  return (
    <button type="button" className="entry-row" onClick={() => sheets.open(<EntryDetail id={entry.id} ids={ids} />, {full: true})}>
      {photo ? <span className="entry-thumb" style={{'--c': category?.color ?? '#8E8E93'} as React.CSSProperties}><Photo src={photo} /></span>
        : <CategoryIcon category={category} size={44} photoUrl={store.photoUrl(category?.stickerPhotoId)} />}
      <span className="entry-copy">
        <strong>{entry.note || category?.name || t('Giao dịch')}</strong>
        <span>{category?.name ?? t('Khác')}{wallet ? ` · ${wallet.name}` : ''}{entry.time ? ` · ${entry.time}` : ''}</span>
      </span>
      <strong className={`entry-amount ${entry.type}`}>{money(entry.amount, entry.type === 'income' ? '+' : '-')}</strong>
    </button>
  );
}

export function GroupedEntries({store, entries}: {store: Store; entries: Entry[]}) {
  const ids = entries.map(entry => entry.id);
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.date) ?? [];
    list.push(entry);
    groups.set(entry.date, list);
  }
  return (
    <div className="entry-groups">
      {[...groups].map(([date, items]) => {
        const spent = items.reduce((sum, item) => sum + (item.type === 'expense' ? item.amount : -item.amount), 0);
        return (
          <section key={date} className="entry-group">
            <header><strong>{longDayLabel(date)}</strong><span className={spent > 0 ? 'expense' : 'income'}>{money(-spent, 'auto')}</span></header>
            <div className="card list">{items.map(entry => <EntryRow key={entry.id} store={store} entry={entry} ids={ids} />)}</div>
          </section>
        );
      })}
    </div>
  );
}
