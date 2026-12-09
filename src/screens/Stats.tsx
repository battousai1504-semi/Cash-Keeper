import {useMemo} from 'react';
import {ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight} from 'lucide-react';
import type {Category, Entry, EntryType} from '../../shared/types';
import {dateKey, daysInMonth, previousPeriod, shiftMonth} from '../../shared/dates';
import {monthLabel, shortMonth} from '../lib/format';
import {compactMoney, money} from '../../shared/money';
import {filterEntries, sortedWallets, totals, useStore} from '../store/hooks';
import type {Store} from '../store/store';
import {useSheets} from '../components/Sheet';
import {CategoryIcon, Empty, Segmented, WalletChips} from '../components/ui';
import {Photo} from '../components/Photo';
import {SearchSheet} from '../sheets/Browse';
import {t} from '../i18n';

export interface StatsState {
  range: 'month' | 'year' | 'all';
  month: string;
  walletId: string;
  type: EntryType;
  view: 'category' | 'cluster' | 'trend';
}

interface Group {category: Category | undefined; id: string; sum: number; entries: Entry[]}

function groupByCategory(store: Store, entries: Entry[]): Group[] {
  const map = new Map<string, Group>();
  for (const entry of entries) {
    const group = map.get(entry.categoryId) ?? {category: store.get('category', entry.categoryId), id: entry.categoryId, sum: 0, entries: []};
    group.sum += entry.amount;
    group.entries.push(entry);
    map.set(entry.categoryId, group);
  }
  return [...map.values()].sort((a, b) => b.sum - a.sum);
}

export function Stats({state, setState}: {state: StatsState; setState: (next: Partial<StatsState>) => void}) {
  const store = useStore();
  const sheets = useSheets();
  const wallets = sortedWallets(store);
  const year = state.month.slice(0, 4);
  const filter = state.range === 'month' ? {month: state.month} : state.range === 'year' ? {year} : {};
  const entries = useMemo(() => filterEntries(store, {...filter, walletId: state.walletId}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, state.range, state.month, state.walletId]);
  const sum = totals(entries);
  const selected = entries.filter(entry => entry.type === state.type);
  const groups = groupByCategory(store, selected);
  // The same stretch of the period before, for the ▲/▼ changes.
  const previous = state.range === 'all' ? null : previousPeriod(state.range, state.month, dateKey());
  const before = useMemo(() => previous ? filterEntries(store, {from: previous.from, to: previous.to, walletId: state.walletId}) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, previous?.from, previous?.to, state.walletId]);
  const beforeSum = totals(before);
  const beforeByCategory = new Map<string, number>();
  for (const entry of before) if (entry.type === state.type) beforeByCategory.set(entry.categoryId, (beforeByCategory.get(entry.categoryId) ?? 0) + entry.amount);
  const compareLabel = !previous ? '' : state.range === 'month'
    ? (previous.partial ? t('So với cùng kỳ {month} (đến ngày {day})', {month: monthLabel(previous.label), day: Number(previous.to.slice(8))}) : t('So với {month}', {month: monthLabel(previous.label)}))
    : (previous.partial ? t('So với cùng kỳ năm {year}', {year: previous.label}) : t('So với năm {year}', {year: previous.label}));
  const savingsRate = sum.income > 0 ? Math.round((sum.income - sum.expense) / sum.income * 100) : null;
  const step = (direction: number) => setState({month: shiftMonth(state.month, state.range === 'year' ? direction * 12 : direction)});
  const label = state.range === 'month' ? monthLabel(state.month) : state.range === 'year' ? t('Năm {year}', {year}) : t('Toàn bộ thời gian');
  const openCategory = (categoryId: string) => sheets.open(
    <SearchSheet categoryId={categoryId} month={state.range === 'month' ? state.month : undefined} type={state.type} />, {full: true});

  return (
    <div className="screen stats">
      <h1 className="large-title">{t('Thống kê')}</h1>
      <Segmented value={state.range} onChange={range => setState({range})} options={[['month', t('Tháng')], ['year', t('Năm')], ['all', t('Tất cả')]]} />
      <div className="period-nav">
        {state.range !== 'all' ? <button type="button" className="round-btn" aria-label={t('Kỳ trước')} onClick={() => step(-1)}><ChevronLeft size={20} /></button> : <span />}
        <strong>{label}</strong>
        {state.range !== 'all' ? <button type="button" className="round-btn" aria-label={t('Kỳ sau')} onClick={() => step(1)}><ChevronRight size={20} /></button> : <span />}
      </div>
      <WalletChips wallets={wallets} value={state.walletId} onChange={walletId => setState({walletId})} />

      <div className="stat-pair selectable">
        <button type="button" className={`stat-card income ${state.type === 'income' ? 'selected' : ''}`} onClick={() => setState({type: 'income'})}>
          <span className="stat-icon"><ArrowDownLeft size={18} strokeWidth={2.6} /></span>
          <div><span>{t('Thu')}{previous && <Delta now={sum.income} before={beforeSum.income} good="up" />}</span><strong>{money(sum.income)}</strong></div>
        </button>
        <button type="button" className={`stat-card expense ${state.type === 'expense' ? 'selected' : ''}`} onClick={() => setState({type: 'expense'})}>
          <span className="stat-icon"><ArrowUpRight size={18} strokeWidth={2.6} /></span>
          <div><span>{t('Chi')}{previous && <Delta now={sum.expense} before={beforeSum.expense} good="down" />}</span><strong>{money(sum.expense)}</strong></div>
        </button>
      </div>
      <div className="card balance-card">
        <div><span>{t('Chênh lệch')}</span><strong className={sum.balance >= 0 ? 'income' : 'expense'}>{money(sum.balance, 'auto')}</strong></div>
        <div className="right"><span>{t('Tỷ lệ tiết kiệm')}</span><strong>{savingsRate === null ? '—' : `${savingsRate}%`}</strong></div>
      </div>
      {compareLabel && (beforeSum.income > 0 || beforeSum.expense > 0) && <p className="compare-note">▲▼ {compareLabel}</p>}

      <Segmented value={state.view} onChange={view => setState({view})} options={[['category', t('Danh mục')], ['cluster', t('Cụm ảnh')], ['trend', t('Xu hướng')]]} />

      {!selected.length ? (
        <Empty title={state.type === 'expense' ? t('Chưa có khoản chi') : t('Chưa có khoản thu')} text={t('Thử chọn kỳ khác hoặc ví khác.')} />
      ) : state.view === 'category' ? (
        <CategoryBreakdown store={store} groups={groups} total={state.type === 'expense' ? sum.expense : sum.income} onOpen={openCategory}
          before={previous ? beforeByCategory : undefined} good={state.type === 'expense' ? 'down' : 'up'} />
      ) : state.view === 'cluster' ? (
        <Clusters store={store} groups={groups} onOpen={openCategory} />
      ) : (
        <Trend entries={selected} state={state} />
      )}
    </div>
  );
}

function Donut({groups, total}: {groups: Group[]; total: number}) {
  const radius = 70, stroke = 26, circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg className="donut" viewBox="0 0 200 200" role="img" aria-label={t('Biểu đồ theo danh mục')}>
      <circle cx="100" cy="100" r={radius} fill="none" stroke="var(--fill)" strokeWidth={stroke} />
      {groups.map(group => {
        const length = total ? group.sum / total * circumference : 0;
        const gap = groups.length > 1 ? Math.min(3, length / 3) : 0;
        const element = (
          <circle key={group.id} cx="100" cy="100" r={radius} fill="none" stroke={group.category?.color ?? '#8E8E93'} strokeWidth={stroke}
            strokeDasharray={`${Math.max(0, length - gap)} ${circumference}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" />
        );
        offset += length;
        return element;
      })}
      <text x="100" y="96" textAnchor="middle" className="donut-value">{compactMoney(total)}</text>
      <text x="100" y="118" textAnchor="middle" className="donut-label">{t('{n} danh mục', {n: groups.length})}</text>
    </svg>
  );
}

/** Change against the previous period, coloured by whether it is good news (less spending, more income). */
function Delta({now, before, good}: {now: number; before: number; good: 'up' | 'down'}) {
  if (!before) return null;
  const change = Math.round((now - before) / before * 100);
  if (!change) return <span className="delta">=</span>;
  const tone = change > 0 === (good === 'up') ? 'good' : 'bad';
  return <span className={`delta ${tone}`}>{change > 0 ? '▲' : '▼'}{Math.abs(change) > 999 ? '999+' : Math.abs(change)}%</span>;
}

function CategoryBreakdown({store, groups, total, onOpen, before, good}: {
  store: Store; groups: Group[]; total: number; onOpen: (id: string) => void; before?: Map<string, number>; good: 'up' | 'down';
}) {
  return (
    <div className="card breakdown">
      <Donut groups={groups} total={total} />
      <div className="list">
        {groups.map(group => {
          const percent = total ? group.sum / total * 100 : 0;
          return (
            <button key={group.id} type="button" className="breakdown-row" onClick={() => onOpen(group.id)}>
              <CategoryIcon category={group.category} size={40} photoUrl={store.photoUrl(group.category?.stickerPhotoId)} />
              <span className="breakdown-copy">
                <span className="breakdown-top"><strong>{group.category?.name ?? t('Khác')}</strong><strong>{money(group.sum)}</strong></span>
                <span className="bar"><i style={{width: `${Math.max(2, percent)}%`, background: group.category?.color}} /></span>
                <span className="breakdown-sub"><span>{t('{n} giao dịch', {n: group.entries.length})}{before && <Delta now={group.sum} before={before.get(group.id) ?? 0} good={good} />}</span><span>{percent.toFixed(percent < 10 ? 1 : 0)}%</span></span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Packs one circle per category, sized by spending, and scatters that category's photos inside it. */
function packCircles(radii: number[], gap = 8) {
  const placed: {x: number; y: number; r: number}[] = [];
  for (const r of radii) {
    if (!placed.length) {
      placed.push({x: 0, y: 0, r});
      continue;
    }
    for (let t = 0; t < 20000; t++) {
      const angle = t * 0.25;
      const distance = 2 + t * 0.35;
      const x = Math.cos(angle) * distance, y = Math.sin(angle) * distance * 0.9;
      if (placed.every(circle => Math.hypot(circle.x - x, circle.y - y) >= circle.r + r + gap)) {
        placed.push({x, y, r});
        break;
      }
    }
  }
  return placed;
}

function seeded(index: number) {
  const value = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function Clusters({store, groups, onOpen}: {store: Store; groups: Group[]; onOpen: (id: string) => void}) {
  const shown = groups.slice(0, 12);
  const max = shown[0]?.sum ?? 1;
  const radii = shown.map(group => 52 + Math.sqrt(group.sum / max) * 60);
  const circles = packCircles(radii);
  const minX = Math.min(...circles.map(c => c.x - c.r)), maxX = Math.max(...circles.map(c => c.x + c.r));
  const minY = Math.min(...circles.map(c => c.y - c.r)), maxY = Math.max(...circles.map(c => c.y + c.r));
  const width = maxX - minX, height = maxY - minY;
  return (
    <div className="card clusters">
      <div className="cluster-stage" style={{aspectRatio: `${width} / ${height}`}}>
        {shown.map((group, index) => {
          const circle = circles[index];
          if (!circle) return null;
          const color = group.category?.color ?? '#8E8E93';
          const photos = group.entries.filter(entry => entry.photoId).slice(0, circle.r > 80 ? 7 : circle.r > 62 ? 4 : 2);
          return (
            <button key={group.id} type="button" className="cluster" onClick={() => onOpen(group.id)}
              style={{
                '--c': color, left: `${(circle.x - circle.r - minX) / width * 100}%`, top: `${(circle.y - circle.r - minY) / height * 100}%`,
                width: `${circle.r * 2 / width * 100}%`, height: `${circle.r * 2 / height * 100}%`,
              } as React.CSSProperties}>
              {photos.length ? photos.map((entry, photoIndex) => {
                const angle = seeded(index * 31 + photoIndex) * Math.PI * 2;
                const spread = photoIndex === 0 ? 0 : 0.18 + seeded(photoIndex * 7 + index) * 0.14;
                return (
                  <span key={entry.id} className="cluster-photo" style={{
                    left: `${50 + Math.cos(angle) * spread * 100}%`, top: `${36 + Math.sin(angle) * spread * 70}%`,
                    transform: `translate(-50%, -50%) rotate(${(seeded(photoIndex + index) - 0.5) * 24}deg)`,
                  }}><Photo src={store.photoUrl(entry.photoId, 'thumb')} /></span>
                );
              }) : <span className="cluster-emoji">{group.category?.emoji ?? '✨'}</span>}
              <span className="cluster-label"><strong>{group.category?.name ?? t('Khác')}</strong><small>{group.entries.length} · {compactMoney(group.sum)}</small></span>
            </button>
          );
        })}
      </div>
      {groups.length > shown.length && <p className="muted small center">{t('Hiện 12 danh mục lớn nhất.')}</p>}
    </div>
  );
}

function Trend({entries, state}: {entries: Entry[]; state: StatsState}) {
  const buckets: {key: string; label: string; sum: number}[] = [];
  if (state.range === 'month') {
    for (let day = 1; day <= daysInMonth(state.month); day++) {
      buckets.push({key: `${state.month}-${String(day).padStart(2, '0')}`, label: day % 5 === 0 || day === 1 ? String(day) : '', sum: 0});
    }
  } else {
    const end = state.range === 'year' ? `${state.month.slice(0, 4)}-12` : dateKey().slice(0, 7);
    for (let index = 11; index >= 0; index--) {
      const month = shiftMonth(end, -index);
      buckets.push({key: month, label: shortMonth(month), sum: 0});
    }
  }
  const index = new Map(buckets.map(bucket => [bucket.key, bucket]));
  for (const entry of entries) {
    const bucket = index.get(state.range === 'month' ? entry.date : entry.date.slice(0, 7));
    if (bucket) bucket.sum += entry.amount;
  }
  const max = Math.max(1, ...buckets.map(bucket => bucket.sum));
  const total = buckets.reduce((sum, bucket) => sum + bucket.sum, 0);
  const average = total / (state.range === 'month' ? buckets.length : buckets.filter(bucket => bucket.sum).length || 1);
  return (
    <div className="card trend">
      <div className="trend-head">
        <div><span>{state.range === 'month' ? t('Trung bình mỗi ngày') : t('Trung bình mỗi tháng')}</span><strong>{money(Math.round(average))}</strong></div>
        <div className="right"><span>{t('Cao nhất')}</span><strong>{money(max === 1 ? 0 : max)}</strong></div>
      </div>
      <div className="bars" role="img" aria-label={t('Biểu đồ xu hướng')}>
        {buckets.map(bucket => (
          <div key={bucket.key} className="bar-col" title={`${bucket.key}: ${money(bucket.sum)}`}>
            <span className={`bar-fill ${state.type}`} style={{height: `${bucket.sum ? Math.max(3, bucket.sum / max * 100) : 0}%`}} />
            <small>{bucket.label}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
