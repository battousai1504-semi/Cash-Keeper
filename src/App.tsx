import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ChartPie, ClipboardList, CreditCard, House, Plus, User} from 'lucide-react';
import type {Profile as ProfileType} from '../shared/types';
import {dateKey} from '../shared/dates';
import {api, ApiError} from './lib/api';
import {Store} from './store/store';
import {StoreContext, useStore} from './store/hooks';
import {SessionContext, cacheProfile, cachedProfile, type Session} from './session';
import {SheetProvider, useSheets} from './components/Sheet';
import {ToastProvider, useToast} from './components/ui';
import {money} from '../shared/money';
import {AuthScreen} from './screens/Auth';
import {QuickPage} from './screens/QuickPage';
import {InstallPage} from './screens/Install';
import {detectPlatform, installSkipped, skipInstall} from './lib/platform';
import {Home, type HomeState, type Navigate} from './screens/Home';
import {Stats, type StatsState} from './screens/Stats';
import {Accounts} from './screens/Accounts';
import {Budget} from './screens/Budget';
import {Profile} from './screens/Profile';
import {EntrySheet} from './sheets/EntrySheet';
import {t} from './i18n';
import {refreshPush} from './lib/push';

type Phase = {name: 'loading'} | {name: 'auth'; notice?: string} | {name: 'ready'; store: Store};

export function App() {
  if (location.pathname.startsWith('/q/')) return <ToastProvider><SheetProvider><QuickPage /></SheetProvider></ToastProvider>;
  return <ToastProvider><Gate /></ToastProvider>;
}

/** Opened in a browser (for example after scanning the QR code): show how to add the app to the Home Screen first. */
function Gate() {
  const [platform] = useState(detectPlatform);
  const [skipped, setSkipped] = useState(installSkipped);
  if (platform.kind !== 'installed' && !skipped) {
    return <InstallPage platform={platform} onSkip={() => { skipInstall(); setSkipped(true); }} />;
  }
  return <Root />;
}

function Root() {
  const [phase, setPhase] = useState<Phase>({name: 'loading'});
  const [user, setUser] = useState<ProfileType | null>(null);
  const current = useRef<Store | null>(null);

  const openStore = useCallback(async (profile: ProfileType) => {
    await current.current?.destroy();
    const store = await Store.open(profile);
    store.onUnauthorized = () => {
      cacheProfile(null);
      setPhase({name: 'auth', notice: t('Phiên đăng nhập đã hết. Hãy đăng nhập lại.')});
    };
    current.current = store;
    cacheProfile(profile);
    setUser(profile);
    setPhase({name: 'ready', store});
    void store.sync();
  }, []);

  const boot = useCallback(async () => {
    try {
      const {user: profile} = await api<{user: ProfileType | null}>('/api/me', {timeout: 8000});
      if (profile) await openStore(profile);
      else {
        cacheProfile(null);
        setPhase({name: 'auth'});
      }
    } catch (error) {
      const cached = cachedProfile();
      // Offline: keep using the book saved on this device.
      if (cached && error instanceof ApiError && (error.offline || error.status >= 500)) await openStore(cached);
      else setPhase({name: 'auth', notice: error instanceof ApiError && error.offline ? t('Cần kết nối mạng để đăng nhập lần đầu.') : undefined});
    }
  }, [openStore]);

  useEffect(() => { void boot(); }, [boot]);

  const session = useMemo<Session | null>(() => user && phase.name === 'ready' ? {
    user,
    updateUser(next) {
      cacheProfile(next);
      setUser(next);
      if (current.current) current.current.user = next;
    },
    async signOut() {
      await api('/api/auth/signout', {method: 'POST'}).catch(() => {});
      const store = current.current;
      current.current = null;
      await store?.destroy();
      if (store) await Store.wipe(store.user.id);
      cacheProfile(null);
      setUser(null);
      setPhase({name: 'auth'});
    },
    reload() {
      setPhase({name: 'loading'});
      void boot();
    },
  } : null, [user, phase.name, boot]);

  if (phase.name === 'loading') return <div className="splash"><img src="/icons/app-192.png" alt="" width={84} height={84} /></div>;
  if (phase.name === 'auth' || !session) return <AuthScreen notice={phase.name === 'auth' ? phase.notice : undefined} onSignedIn={profile => void openStore(profile)} />;
  return (
    <SessionContext.Provider value={session}>
      <StoreContext.Provider value={phase.store}>
        <SheetProvider>
          <Shell store={phase.store} />
        </SheetProvider>
      </StoreContext.Provider>
    </SessionContext.Provider>
  );
}

type Tab = 'home' | 'stats' | 'accounts' | 'budget' | 'profile';
const TABS: [Tab, string, typeof House][] = [
  ['home', t('Trang chủ'), House], ['stats', t('Thống kê'), ChartPie], ['accounts', t('Tài khoản'), ClipboardList], ['budget', t('Ngân sách'), CreditCard], ['profile', t('Cá nhân'), User],
];

function Shell({store}: {store: Store}) {
  useStore();
  const sheets = useSheets();
  // The add button slides away while scrolling down so it never covers calendar days, and returns on scroll up.
  const [fabHidden, setFabHidden] = useState(false);
  useEffect(() => {
    let last = scrollY;
    const onScroll = () => {
      const y = scrollY;
      if (y > last + 6 && y > 40) setFabHidden(true);
      else if (y < last - 6 || y <= 40) setFabHidden(false);
      last = y;
    };
    addEventListener('scroll', onScroll, {passive: true});
    return () => removeEventListener('scroll', onScroll);
  }, []);
  const [tab, setTab] = useState<Tab>('home');
  const today = dateKey();
  const [home, setHome] = useState<HomeState>({mode: 'month', day: today, walletId: '', monthView: 'calendar'});
  const [stats, setStats] = useState<StatsState>({range: 'month', month: today.slice(0, 7), walletId: '', type: 'expense', view: 'category'});
  const [budgetMonth, setBudgetMonth] = useState(today.slice(0, 7));
  const [profilePage, setProfilePage] = useState('');

  const toast = useToast();
  useEffect(() => {
    store.onRecurring = entries => {
      const total = entries.reduce((sum, entry) => sum + (entry.type === 'income' ? entry.amount : -entry.amount), 0);
      toast(entries.length === 1
        ? t('Đã tự ghi giao dịch định kỳ: {note} {amount}', {note: entries[0].note || store.get('category', entries[0].categoryId)?.name || '', amount: money(entries[0].amount, entries[0].type === 'income' ? '+' : '-')})
        : t('Đã tự ghi {n} giao dịch định kỳ ({amount})', {n: entries.length, amount: money(total, 'auto')}));
    };
    return () => { store.onRecurring = () => {}; };
  }, [store, toast]);

  // Sync when the app comes back to the foreground, comes online, and every minute while open.
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) void store.sync(); };
    const onOnline = () => void store.sync();
    document.addEventListener('visibilitychange', onVisible);
    addEventListener('online', onOnline);
    const timer = setInterval(() => { if (!document.hidden) void store.sync(); }, 60000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, [store]);

  const select = (next: Tab) => {
    if (next === tab) {
      if (next === 'profile') setProfilePage('');
      if (next === 'home') setHome(current => ({...current, day: dateKey()}));
    }
    setTab(next);
    window.scrollTo({top: 0});
  };
  const openPage = (page: string) => {
    setProfilePage(page);
    window.scrollTo({top: 0});
  };
  const navigate: Navigate = (next, options = {}) => {
    if (next === 'budget' && options.month) setBudgetMonth(options.month);
    if (next === 'profile') setProfilePage(options.page ?? '');
    setTab(next);
    window.scrollTo({top: 0});
  };
  // Opened from a notification: "?add=1" starts a new transaction, "?tab=budget" shows the budget.
  const openIntent = useRef<(url: string) => void>(() => {});
  openIntent.current = (url: string) => {
    const params = new URL(url, location.origin).searchParams;
    if (params.get('tab') === 'budget') navigate('budget', {month: dateKey().slice(0, 7)});
    if (params.has('add')) {
      setTab('home');
      sheets.open(<EntrySheet />, {full: true});
    }
  };
  useEffect(() => {
    if (/[?&](add|tab)=/.test(location.search)) {
      openIntent.current(location.href);
      history.replaceState(null, '', '/');
    }
    const onMessage = (event: MessageEvent) => { if (event.data?.type === 'open') openIntent.current(event.data.url); };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    void refreshPush();
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, []);

  const add = () => sheets.open(<EntrySheet date={tab === 'home' && home.mode === 'day' ? home.day : undefined} walletId={home.walletId || undefined} />, {full: true});

  // Inside a profile sub-page, swiping from left to right goes back, following the finger like iOS.
  const mainRef = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef(profilePage);
  pageRef.current = profilePage;
  const openRef = useRef(openPage);
  openRef.current = openPage;
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let start: {x: number; y: number} | null = null;
    let axis: 'x' | 'y' | null = null;
    let dx = 0;
    let frame = 0;
    const samples: {x: number; t: number}[] = [];
    const paint = () => {
      frame = 0;
      if (slotRef.current) slotRef.current.style.transform = `translate3d(${dx}px, 0, 0)`;
    };
    const onStart = (event: TouchEvent) => {
      const target = event.target as HTMLElement;
      if (!pageRef.current || event.touches.length !== 1 || target.closest('.chips, input, textarea, select, .no-swipe')) {
        start = null;
        return;
      }
      start = {x: event.touches[0].clientX, y: event.touches[0].clientY};
      axis = null;
      dx = 0;
      samples.length = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!start || axis === 'y') return;
      const x = event.touches[0].clientX;
      const moveX = x - start.x;
      const moveY = event.touches[0].clientY - start.y;
      if (!axis) {
        if (Math.hypot(moveX, moveY) < 8) return;
        axis = moveX > 0 && moveX > Math.abs(moveY) * 1.2 ? 'x' : 'y';
        if (axis === 'y') return;
        if (slotRef.current) slotRef.current.style.transition = 'none';
      }
      event.preventDefault();
      dx = Math.max(0, moveX);
      samples.push({x, t: performance.now()});
      if (samples.length > 5) samples.shift();
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onEnd = () => {
      if (!start) return;
      const swiping = axis === 'x';
      start = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      const slot = slotRef.current;
      if (!swiping || !slot) return;
      const first = samples[0], last = samples[samples.length - 1];
      const velocity = first && last ? (last.x - first.x) / Math.max(1, last.t - first.t) : 0;
      if (dx > Math.min(innerWidth, 560) * 0.3 || velocity > 0.4) {
        slot.style.transition = 'transform 0.2s cubic-bezier(0.3, 0.6, 0.4, 1)';
        slot.style.transform = 'translate3d(100%, 0, 0)';
        setTimeout(() => {
          slot.style.transition = '';
          slot.style.transform = '';
          openRef.current('');
        }, 200);
      } else {
        slot.style.transition = 'transform 0.28s cubic-bezier(0.25, 1, 0.5, 1)';
        slot.style.transform = '';
      }
    };
    main.addEventListener('touchstart', onStart, {passive: true});
    main.addEventListener('touchmove', onMove, {passive: false});
    main.addEventListener('touchend', onEnd);
    main.addEventListener('touchcancel', onEnd);
    return () => {
      main.removeEventListener('touchstart', onStart);
      main.removeEventListener('touchmove', onMove);
      main.removeEventListener('touchend', onEnd);
      main.removeEventListener('touchcancel', onEnd);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="app">
      <main className="content" ref={mainRef}>
        <div key={`${tab}/${profilePage}`} ref={slotRef} className="screen-slot">
          {!store.loaded && tab !== 'profile' ? <LoadingScreen store={store} /> : <>
            {tab === 'home' && <Home state={home} setState={next => setHome(current => ({...current, ...next}))} navigate={navigate} />}
            {tab === 'stats' && <Stats state={stats} setState={next => setStats(current => ({...current, ...next}))} />}
            {tab === 'accounts' && <Accounts />}
            {tab === 'budget' && <Budget month={budgetMonth} setMonth={setBudgetMonth} />}
            {tab === 'profile' && <Profile page={profilePage} setPage={openPage} />}
          </>}
        </div>
      </main>
      {(tab === 'home' || tab === 'stats') && (
        <button type="button" className={`fab ${fabHidden ? 'away' : ''}`} aria-label={t('Thêm giao dịch')} onClick={add}><Plus size={30} strokeWidth={2.6} /></button>
      )}
      <nav className="tabbar" aria-label={t('Điều hướng')}>
        {TABS.map(([key, label, Icon]) => (
          <button key={key} type="button" className={tab === key ? 'active' : ''} aria-current={tab === key ? 'page' : undefined} onClick={() => select(key)}>
            <Icon size={24} strokeWidth={tab === key ? 2.4 : 2} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/** Shown on a device that has not received the book yet, so an empty ledger never flashes. */
function LoadingScreen({store}: {store: Store}) {
  const failed = store.status === 'offline' || store.status === 'error';
  return (
    <div className="screen loading-screen" aria-busy={!failed}>
      <div className="skeleton-row"><span className="skeleton circle" /><span className="skeleton line" /></div>
      <div className="stat-pair"><span className="skeleton card" /><span className="skeleton card" /></div>
      <span className="skeleton block" />
      <p className="muted center">
        {failed ? t('Không tải được sổ. Kiểm tra kết nối mạng rồi thử lại.') : t('Đang tải sổ của bạn…')}
      </p>
      {failed && <button type="button" className="btn soft" onClick={() => store.sync()}>{t('Thử lại')}</button>}
    </div>
  );
}
