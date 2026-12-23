import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle, ArrowDownLeft, ArrowUpRight, BellOff, CalendarDays, ChevronLeft, ChevronRight, CloudOff, Images, Inbox as InboxIcon, List, Plus, RotateCcw, Search, X,
} from 'lucide-react';
import type {Entry} from '../../shared/types';
import {asDate, dateKey, daysInMonth, shiftDay, shiftMonth, streak, weekStart} from '../../shared/dates';
import {api} from '../lib/api';
import type {PushSettings} from '../lib/push';
import {useSession} from '../session';
import {WEEKDAYS, WEEKDAYS_STRIP, dateTime, dayLabel, monthLabel, weekRangeLabel} from '../lib/format';
import {compactMoney, money} from '../../shared/money';
import {budgetFor, filterEntries, sortedWallets, totals, useOnline, useStore} from '../store/hooks';
import type {Store} from '../store/store';
import {useSheets} from '../components/Sheet';
import {Avatar, Empty, Segmented, WalletChips, useToast} from '../components/ui';
import {GroupedEntries, PhotoCard} from '../components/entries';
import {Photo} from '../components/Photo';
import {EntrySheet} from '../sheets/EntrySheet';
import {GallerySheet, SearchSheet} from '../sheets/Browse';
import {InboxSheet} from '../sheets/InboxSheet';
import {t} from '../i18n';

export interface HomeState {
  mode: 'day' | 'month';
  day: string;
  walletId: string;
  monthView: 'calendar' | 'list';
}

export function StatPair({income, expense, compact}: {income: number; expense: number; compact?: boolean}) {
  return (
    <div className="stat-pair">
      <div className="stat-card expense">
        <span className="stat-icon"><ArrowUpRight size={18} strokeWidth={2.6} /></span>
        <div><strong>{compact ? compactMoney(expense) : money(expense)}</strong><span>{t('Chi')}</span></div>
      </div>
      <div className="stat-card income">
        <span className="stat-icon"><ArrowDownLeft size={18} strokeWidth={2.6} /></span>
        <div><strong>{compact ? compactMoney(income) : money(income)}</strong><span>{t('Thu')}</span></div>
      </div>
    </div>
  );
}


/** Horizontal swipe helper for calendars: swipe the month or week card to move to the next or previous one. */
function useSwipe(onSwipe: (direction: 1 | -1) => void) {
  const start = useRef<{x: number; y: number} | null>(null);
  return {
    onTouchStart: (event: React.TouchEvent) => { start.current = {x: event.touches[0].clientX, y: event.touches[0].clientY}; },
    onTouchEnd: (event: React.TouchEvent) => {
      if (!start.current) return;
      const dx = event.changedTouches[0].clientX - start.current.x;
      const dy = event.changedTouches[0].clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) onSwipe(dx < 0 ? 1 : -1);
    },
  };
}

/** Opens another tab from Home: the budget of a month, or a Profile page. */
export type Navigate = (tab: 'budget' | 'profile', options?: {page?: string; month?: string}) => void;

export function Home({state, setState, navigate}: {state: HomeState; setState: (next: Partial<HomeState>) => void; navigate: Navigate}) {
  const store = useStore();
  const sheets = useSheets();
  const month = state.day.slice(0, 7);
  const today = dateKey();
  const wallets = sortedWallets(store);
  const walletId = wallets.some(wallet => wallet.id === state.walletId) ? state.walletId : '';
  const monthEntries = useMemo(() => filterEntries(store, {month, walletId}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, month, walletId]);
  const periodEntries = state.mode === 'day' ? monthEntries.filter(entry => entry.date === state.day) : monthEntries;
  const sum = totals(periodEntries);
  const inbox = store.list('inbox');
  const hour = new Date().getHours();
  const greeting = hour < 11 ? t('Chào buổi sáng,') : hour < 14 ? t('Chào buổi trưa,') : hour < 18 ? t('Chào buổi chiều,') : t('Chào buổi tối,');

  return (
    <div className="screen home">
      <header className="home-header">
        <button type="button" className="greeting" onClick={() => navigate('profile')}>
          <Avatar name={store.user.name} src={store.user.avatar} size={46} />
          <span><small>{greeting}</small><strong>{store.user.name}</strong></span>
        </button>
        <div className="header-actions">
          <SyncChip />
          <button type="button" className="round-btn" aria-label={t('Ảnh giao dịch')} onClick={() => sheets.open(<GallerySheet month={month} walletId={walletId} />, {full: true})}><Images size={20} /></button>
          <button type="button" className="round-btn" aria-label={t('Tìm giao dịch')} onClick={() => sheets.open(<SearchSheet />, {full: true})}><Search size={20} /></button>
        </div>
      </header>

      <div className="home-period">
        <StreakPill />
        <Segmented value={state.mode} onChange={mode => setState({mode})} options={[['day', t('Ngày')], ['month', t('Tháng')]]} size="small" />
      </div>
      <StatPair income={sum.income} expense={sum.expense} />
      {!walletId && <BudgetStrip month={month} today={today} onOpen={() => navigate('budget', {month})} />}
      <StartChecklist navigate={navigate} addEntry={() => sheets.open(<EntrySheet />, {full: true})} />

      {inbox.length > 0 && (
        <button type="button" className="inbox-banner" onClick={() => sheets.open(<InboxSheet />, {full: true})}>
          <span className="inbox-icon"><InboxIcon size={20} /></span>
          <span><strong>{t('{n} ảnh chờ phân loại', {n: inbox.length})}</strong><small>{t('Từ phím tắt quét nhanh. Chạm để chọn danh mục.')}</small></span>
          <ChevronRight size={18} />
        </button>
      )}

      <NudgeSilentCard onOpen={() => navigate('profile', {page: 'nudge'})} />

      <WalletChips wallets={wallets} value={walletId} onChange={id => setState({walletId: id})} />

      {state.mode === 'month'
        ? <MonthCard store={store} month={month} entries={monthEntries} state={state} setState={setState} today={today} walletId={walletId} />
        : <DayView store={store} entries={periodEntries} state={state} setState={setState} today={today} walletId={walletId} />}
    </div>
  );
}

function MonthCard({store, month, entries, state, setState, today, walletId}: {
  store: Store; month: string; entries: Entry[]; state: HomeState; setState: (next: Partial<HomeState>) => void; today: string; walletId: string;
}) {
  const sheets = useSheets();
  const changeMonth = (step: number) => {
    const next = shiftMonth(month, step);
    setState({day: `${next}-${String(Math.min(Number(state.day.slice(8)), daysInMonth(next))).padStart(2, '0')}`});
  };
  const swipe = useSwipe(changeMonth);
  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of entries) map.set(entry.date, [...(map.get(entry.date) ?? []), entry]);
    return map;
  }, [entries]);
  const photoCount = entries.filter(entry => entry.photoId).length;
  const first = `${month}-01`;
  const offset = (asDate(first).getDay() + 6) % 7;
  const length = daysInMonth(month);
  const cells = Array.from({length: Math.ceil((offset + length) / 7) * 7}, (_, index) => index - offset + 1);

  return (
    <section className="card month-card" {...swipe}>
      <header className="month-head">
        <div className="month-title">
          <h2>{monthLabel(month)}</h2>
          <span>{t('{n} giao dịch', {n: entries.length})}{photoCount ? t(' · {n} ảnh', {n: photoCount}) : ''}</span>
        </div>
        <button type="button" className="round-btn small" aria-label={t('Tháng trước')} onClick={() => changeMonth(-1)}><ChevronLeft size={18} /></button>
        <button type="button" className="round-btn small" aria-label={t('Tháng sau')} onClick={() => changeMonth(1)}><ChevronRight size={18} /></button>
        <button type="button" className="round-btn small" aria-label={state.monthView === 'calendar' ? t('Xem danh sách') : t('Xem lịch')}
          onClick={() => setState({monthView: state.monthView === 'calendar' ? 'list' : 'calendar'})}>
          {state.monthView === 'calendar' ? <List size={18} /> : <CalendarDays size={18} />}
        </button>
      </header>
      {state.monthView === 'list' ? (
        entries.length ? <GroupedEntries store={store} entries={entries} /> : <Empty title={t('Chưa có giao dịch trong tháng')} />
      ) : (
        <div className="calendar">
          {WEEKDAYS.map(day => <span key={day} className="weekday">{day}</span>)}
          {cells.map((number, index) => {
            if (number < 1 || number > length) return <span key={index} className="cal-cell outside" />;
            const date = `${month}-${String(number).padStart(2, '0')}`;
            const items = byDay.get(date) ?? [];
            const photos = items.filter(item => item.photoId);
            const isToday = date === today;
            return (
              <button key={date} type="button" className={`cal-cell ${isToday ? 'today' : ''}`}
                aria-label={t('Ngày {day}, {n} giao dịch', {day: number, n: items.length})}
                onClick={() => items.length ? setState({day: date, mode: 'day'}) : sheets.open(<EntrySheet date={date} walletId={walletId || undefined} />, {full: true})}>
                <span className="cal-visual">
                  {photos.length > 0 ? (
                    <span className="cal-stack">
                      {photos.slice(0, 2).reverse().map((item, layer, arr) => (
                        <span key={item.id} className={`cal-photo layer-${arr.length - 1 - layer}`}><Photo src={store.photoUrl(item.photoId, 'thumb')} /></span>
                      ))}
                    </span>
                  ) : items.length > 0 ? (
                    <span className="cal-emoji" style={{'--c': store.get('category', items[0].categoryId)?.color ?? '#8E8E93'} as React.CSSProperties}>
                      {store.get('category', items[0].categoryId)?.emoji ?? '✨'}
                    </span>
                  ) : date > today ? <span className="cal-add future" /> : <span className="cal-add"><Plus size={16} /></span>}
                  {items.length > 1 && <span className="cal-badge">+{items.length - 1}</span>}
                </span>
                <span className="cal-num">{number}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

function DayView({store, entries, state, setState, today, walletId}: {
  store: Store; entries: Entry[]; state: HomeState; setState: (next: Partial<HomeState>) => void; today: string; walletId: string;
}) {
  const sheets = useSheets();
  const start = weekStart(state.day);
  const days = Array.from({length: 7}, (_, index) => shiftDay(start, index));
  const weekEntries = filterEntries(store, {from: days[0], to: days[6], walletId});
  const counts = new Map<string, number>();
  for (const entry of weekEntries) counts.set(entry.date, (counts.get(entry.date) ?? 0) + 1);
  const sum = totals(entries);
  const range = weekRangeLabel(days[0], days[6]);
  const ids = entries.map(entry => entry.id);
  const swipe = useSwipe(direction => setState({day: shiftDay(state.day, direction * 7)}));

  return (
    <>
      <div className="day-head">
        <h2>{dayLabel(state.day)}</h2>
        <div className="day-sums">
          {sum.expense > 0 && <span className="expense"><ArrowUpRight size={15} /> {money(sum.expense)}</span>}
          {sum.income > 0 && <span className="income"><ArrowDownLeft size={15} /> {money(sum.income)}</span>}
        </div>
      </div>
      <section className="card week-card" {...swipe}>
        <header>
          <button type="button" className="round-btn small tinted" aria-label={t('Tuần trước')} onClick={() => setState({day: shiftDay(state.day, -7)})}><ChevronLeft size={18} /></button>
          <span className="week-range">{range}</span>
          <span className="count-pill">{t('{n} giao dịch', {n: entries.length})}</span>
          <button type="button" className="round-btn small tinted" aria-label={t('Tuần sau')} onClick={() => setState({day: shiftDay(state.day, 7)})}><ChevronRight size={18} /></button>
        </header>
        <div className="week-days">
          {days.map((date, index) => (
            <button key={date} type="button" className={`week-day ${date === state.day ? 'selected' : ''} ${date === today ? 'today' : ''}`} onClick={() => setState({day: date})}>
              <small>{WEEKDAYS_STRIP[index]}</small>
              <strong>{Number(date.slice(8))}</strong>
              <i className={counts.get(date) ? 'dot' : 'dot off'} />
            </button>
          ))}
        </div>
        {state.day !== today && (
          <button type="button" className="today-pill" onClick={() => setState({day: today})}><RotateCcw size={15} /> {t('Hôm nay')}</button>
        )}
      </section>
      {entries.length ? (
        <div className="photo-grid">
          {entries.map(entry => <PhotoCard key={entry.id} store={store} entry={entry} ids={ids} />)}
        </div>
      ) : (
        <Empty title={t('Chưa có giao dịch')} text={state.day === today ? t('Chụp hóa đơn hoặc nhập nhanh khoản chi đầu tiên hôm nay.') : t('Ngày này chưa ghi khoản nào.')}
          action={<button type="button" className="btn soft small" onClick={() => sheets.open(<EntrySheet date={state.day} walletId={walletId || undefined} />, {full: true})}><Plus size={16} /> {t('Thêm giao dịch')}</button>} />
      )}
    </>
  );
}

/** Shown next to the header buttons only when changes cannot reach the server. */
function SyncChip() {
  const store = useStore();
  const toast = useToast();
  const online = useOnline();
  const offline = !online || store.status === 'offline';
  if (!offline && store.status !== 'error') return null;
  const tell = () => {
    void store.sync();
    if (offline) {
      toast(store.pending ? t('Đang ngoại tuyến. {n} thay đổi sẽ tự gửi khi có mạng.', {n: store.pending}) : t('Đang ngoại tuyến. Vẫn ghi được, sẽ tự đồng bộ khi có mạng.'), 'warn');
    } else {
      toast(t('Chưa đồng bộ được: {error}', {error: store.error}), 'error');
    }
  };
  return (
    <button type="button" className={`sync-chip ${offline ? 'offline' : 'error'}`} onClick={tell}
      aria-label={offline ? t('Ngoại tuyến') : t('Lỗi đồng bộ')}>
      {offline ? <CloudOff size={17} /> : <AlertCircle size={17} />}
      {store.pending > 0 && <span>{store.pending}</span>}
    </button>
  );
}

/** One line of budget progress for the month on screen. Tapping it opens the Budget tab. */
function BudgetStrip({month, today, onOpen}: {month: string; today: string; onOpen: () => void}) {
  const store = useStore();
  const limit = budgetFor(store, month)?.amount ?? 0;
  if (limit <= 0) return null;
  const spent = filterEntries(store, {month, type: 'expense'}).reduce((sum, entry) => sum + entry.amount, 0);
  const percent = Math.round(spent / limit * 100);
  const remaining = limit - spent;
  const daysLeft = today.slice(0, 7) === month ? daysInMonth(month) - Number(today.slice(8)) + 1 : 0;
  const tone = percent >= 100 ? 'over' : percent >= 80 ? 'warn' : '';
  return (
    <button type="button" className={`budget-strip ${tone}`} onClick={onOpen}>
      <span className="budget-strip-top">
        <strong>{t('Ngân sách')} · {percent}%</strong>
        <span>
          {remaining < 0 ? t('vượt {amount}', {amount: money(-remaining)})
            : daysLeft ? t('còn {amount} · {perDay}/ngày', {amount: money(remaining), perDay: compactMoney(Math.floor(remaining / daysLeft))})
            : t('còn {amount}', {amount: money(remaining)})}
        </span>
      </span>
      <span className="bar"><i style={{width: `${Math.min(100, percent)}%`}} /></span>
    </button>
  );
}

const CHECKLIST_KEY = 'cashkeeper-checklist-hidden';
const SHORTCUT_KEY = 'cashkeeper-shortcut-on';

/** Getting-started steps for a new book. Hides itself when everything is done or the user closes it. */
function StartChecklist({navigate, addEntry}: {navigate: Navigate; addEntry: () => void}) {
  const store = useStore();
  const session = useSession();
  const [hidden, setHidden] = useState(() => localStorage.getItem(CHECKLIST_KEY) === session.user.id);
  const [shortcut, setShortcut] = useState(() => localStorage.getItem(SHORTCUT_KEY) === session.user.id);
  const steps = [
    {done: store.list('entry').length > 0, title: t('Ghi khoản chi đầu tiên'), onClick: addEntry},
    {done: store.list('budget').length > 0, title: t('Đặt ngân sách tháng'), onClick: () => navigate('budget')},
    {done: shortcut, title: t('Cài quét nhanh chuyển khoản'), onClick: () => navigate('profile', {page: 'shortcut'})},
    {done: !!session.user.hasRecovery, title: t('Tạo mã khôi phục'), onClick: () => navigate('profile', {page: 'account'})},
  ];
  const doneCount = steps.filter(step => step.done).length;
  const visible = !hidden && doneCount < steps.length;

  // Whether the quick-scan shortcut is set up lives on the server; ask once while the card is visible.
  useEffect(() => {
    if (!visible || shortcut) return;
    let live = true;
    api<{enabled: boolean}>('/api/shortcut').then(result => {
      if (!live || !result.enabled) return;
      localStorage.setItem(SHORTCUT_KEY, session.user.id);
      setShortcut(true);
    }, () => {});
    return () => { live = false; };
  }, [visible, shortcut, session.user.id]);

  if (!visible) return null;
  return (
    <section className="card checklist">
      <header>
        <span><strong>{t('Bắt đầu với CashKeeper')}</strong><small>{t('{done}/{total} bước', {done: doneCount, total: steps.length})}</small></span>
        <button type="button" className="round-btn small plain" aria-label={t('Ẩn')} onClick={() => {
          localStorage.setItem(CHECKLIST_KEY, session.user.id);
          setHidden(true);
        }}><X size={18} /></button>
      </header>
      <span className="bar"><i style={{width: `${doneCount / steps.length * 100}%`}} /></span>
      {/* Finished steps drop off so the card stays short and the calendar stays in view. */}
      {steps.filter(step => !step.done).map(step => (
        <button key={step.title} type="button" className="checklist-step" onClick={step.onClick}>
          <span className="checklist-mark" />
          <span>{step.title}</span>
          <ChevronRight size={18} />
        </button>
      ))}
    </section>
  );
}

const NUDGE_SILENT_KEY = 'cashkeeper-nudge-silent-hidden';
let nudgeCheck: {userId: string; result: Promise<PushSettings | null>} | undefined;

/** The banking-app automation used to call and then went quiet, which nobody notices because nothing happens. */
function NudgeSilentCard({onOpen}: {onOpen: () => void}) {
  const {user} = useSession();
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [hidden, setHidden] = useState(() => localStorage.getItem(NUDGE_SILENT_KEY));
  useEffect(() => {
    let live = true;
    // Once per app start is enough; Home mounts again on every tab change.
    if (nudgeCheck?.userId !== user.id) nudgeCheck = {userId: user.id, result: api<PushSettings>('/api/push').catch(() => null)};
    nudgeCheck.result.then(result => { if (live) setSettings(result); });
    return () => { live = false; };
  }, [user.id]);
  const mark = `${user.id}:${settings?.nudgeCalledAt ?? settings?.nudgeLinkAt}`;
  if (!settings?.nudgeSilent || hidden === mark) return null;
  return (
    <div className="inbox-banner">
      <span className="inbox-icon"><BellOff size={20} /></span>
      <button type="button" className="banner-text" onClick={onOpen}>
        <strong>{t('Nhắc ghi đã ngừng chạy')}</strong>
        <small>{settings.nudgeCalledAt ? t('Tự động hoá gọi tới lần cuối {time}.', {time: dateTime(settings.nudgeCalledAt)}) : t('Chưa nhận được lần gọi nào từ tự động hoá.')} {t('Chạm để sửa.')}</small>
      </button>
      <button type="button" className="round-btn small plain" aria-label={t('Ẩn')} onClick={() => {
        localStorage.setItem(NUDGE_SILENT_KEY, mark);
        setHidden(mark);
      }}><X size={18} /></button>
    </div>
  );
}

/** Days in a row with something recorded. Recurring entries the app wrote by itself do not count. */
function StreakPill() {
  const store = useStore();
  const toast = useToast();
  const today = dateKey();
  const run = useMemo(() => streak(store.list('entry').filter(entry => !entry.recurringId).map(entry => entry.date), today),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store.revision, today]);
  if (run.current < 1) return null;
  const explain = () => toast(run.today
    ? t('{n} ngày liên tiếp có ghi chép. Kỷ lục: {best} ngày.', {n: run.current, best: run.best})
    : t('Ghi một khoản hôm nay để giữ chuỗi {n} ngày. Kỷ lục: {best} ngày.', {n: run.current, best: run.best}));
  return (
    <button type="button" className={`streak-pill ${run.today ? '' : 'pending'}`} onClick={explain}
      aria-label={t('{n} ngày liên tiếp', {n: run.current})}>
      <span aria-hidden="true">🔥</span> {t('{n} ngày', {n: run.current})}
    </button>
  );
}
