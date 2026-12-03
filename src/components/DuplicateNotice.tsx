import {AlertTriangle} from 'lucide-react';
import type {Category} from '../../shared/types';
import type {RecentItem} from '../../shared/receipt';
import {dateKey} from '../../shared/dates';
import {money} from '../../shared/money';
import {longDayLabel, timeOfDay} from '../lib/format';
import {t} from '../i18n';

/** Warns that the same amount was already recorded (or is waiting) around the same time. */
export function DuplicateNotice({item, categories, busy, onDiscard}: {item: RecentItem; categories: Category[]; busy?: boolean; onDiscard: () => void}) {
  const category = categories.find(entry => entry.id === item.categoryId);
  const when = `${longDayLabel(item.date || dateKey(new Date(item.createdAt)))}${item.time ? ` · ${item.time}` : item.kind === 'inbox' ? ` · ${timeOfDay(item.createdAt)}` : ''}`;
  return (
    <div className="duplicate-notice" role="alert">
      <AlertTriangle size={20} />
      <span>
        <strong>{item.kind === 'inbox' ? t('Có ảnh {amount} khác đang chờ phân loại', {amount: money(item.amount ?? 0)}) : t('Có vẻ đã ghi rồi')}</strong>
        <small>{item.kind === 'entry'
          ? `${category ? `${category.emoji} ${category.name} · ` : ''}${money(item.amount ?? 0)} · ${when}${item.note ? ` · ${item.note}` : ''}`
          : when}</small>
        <button type="button" className="text-btn danger" disabled={busy} onClick={onDiscard}>{t('Bỏ ảnh này')}</button>
      </span>
    </div>
  );
}
