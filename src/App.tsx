import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ChartPie, ClipboardList, CreditCard, House, Plus, User} from 'lucide-react';
import type {Profile as ProfileType} from '../shared/types';
import {dateKey} from '../shared/dates';
import {api, ApiError} from './lib/api';
import {Store} from './store/store';
import {StoreContext} from './store/hooks';
import {SessionContext, cacheProfile, cachedProfile, type Session} from './session';
import {SheetProvider, useSheets} from './components/Sheet';
import {ToastProvider} from './components/ui';
import {AuthScreen} from './screens/Auth';
import {QuickPage} from './screens/QuickPage';
import {InstallPage} from './screens/Install';
import {detectPlatform, installSkipped, skipInstall} from './lib/platform';
import {Home, type HomeState} from './screens/Home';
import {Stats, type StatsState} from './screens/Stats';
import {Accounts} from './screens/Accounts';
import {Budget} from './screens/Budget';
import {Profile} from './screens/Profile';
import {EntrySheet} from './sheets/EntrySheet';
import {t} from './i18n';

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
const TAB_ORDER: Tab[] = ['home', 'stats', 'accounts', 'budget', 'profile'];
const TABS: [Tab, string, typeof House][] = [
  ['home', t('Trang chủ'), House], ['stats', t('Thống kê'), ChartPie], ['accounts', t('Tài khoản'), ClipboardList], ['budget', t('Ngân sách'), CreditCard], ['profile', t('Cá nhân'), User],
];

function Shell({store}: {store: Store}) {
  const sheets = useSheets();
  const [tab, setTab] = useState<Tab>('home');
  const today = dateKey();
  const [home, setHome] = useState<HomeState>({mode: 'month', day: today, walletId: '', monthView: 'calendar'});
  const [stats, setStats] = useState<StatsState>({range: 'month', month: today.slice(0, 7), walletId: '', type: 'expense', view: 'category'});
  const [budgetMonth, setBudgetMonth] = useState(today.slice(0, 7));
  const [profilePage, setProfilePage] = useState('');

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

  // Direction of the last screen change: the new screen slides in from that side.
  const enterFrom = useRef<'right' | 'left' | null>(null);
  const select = (next: Tab) => {
    if (next === tab) {
      if (next === 'profile') setProfilePage('');
      if (next === 'home') setHome(current => ({...current, day: dateKey()}));
    }
    const from = TAB_ORDER.indexOf(next) - TAB_ORDER.indexOf(tab);
    enterFrom.current = from > 0 ? 'right' : from < 0 ? 'left' : null;
    setTab(next);
    window.scrollTo({top: 0});
  };
  const openPage = (page: string) => {
    enterFrom.current = page ? 'right' : 'left';
    setProfilePage(page);
    window.scrollTo({top: 0});
  };
  const add = () => sheets.open(<EntrySheet date={tab === 'home' && home.mode === 'day' ? home.day : undefined} walletId={home.walletId || undefined} />, {full: true});

  const mainRef = useRef<HTMLElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const screenKey = `${tab}/${profilePage}`;

  // The new screen glides in from the side it came from.
  useLayoutEffect(() => {
    const slot = slotRef.current;
    const from = enterFrom.current;
    enterFrom.current = null;
    if (!slot || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const offset = Math.min(innerWidth, 560) * 0.22 * (from === 'right' ? 1 : -1);
    slot.animate(
      [{transform: `translate3d(${offset}px, 0, 0)`, opacity: 0.25}, {transform: 'translate3d(0, 0, 0)', opacity: 1}],
      {duration: 300, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)'},
    );
  }, [screenKey]);

  // Horizontal swipes move between tabs; inside a profile sub-page a left-to-right swipe goes back.
  const current = useRef({tab, profilePage, select, openPage});
  current.current = {tab, profilePage, select, openPage};
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    let start: {x: number; y: number} | null = null;
    let axis: 'x' | 'y' | null = null;
    let dx = 0;
    let busy = false;
    let frame = 0;
    // Recent positions give the release velocity, so a quick flick counts even when short.
    let samples: {x: number; t: number}[] = [];
    const width = () => Math.min(innerWidth, 560);
    const target = () => {
      const {tab: active, profilePage: page} = current.current;
      if (page) return dx > 0 ? 'back' : null;
      const next = TAB_ORDER[TAB_ORDER.indexOf(active) + (dx < 0 ? 1 : -1)];
      return next ?? null;
    };
    const paint = () => {
      frame = 0;
      const slot = slotRef.current;
      if (!slot) return;
      const blocked = !target();
      const offset = blocked ? Math.sign(dx) * Math.pow(Math.abs(dx), 0.7) : dx;
      slot.style.transform = `translate3d(${offset}px, 0, 0)`;
      slot.style.opacity = String(blocked ? 1 : 1 - Math.min(0.35, Math.abs(dx) / width() * 0.5));
    };
    const settle = (slot: HTMLElement) => {
      slot.style.transform = '';
      slot.style.opacity = '';
      slot.style.willChange = '';
    };
    const onStart = (event: TouchEvent) => {
      const element = event.target as HTMLElement;
      if (busy || event.touches.length !== 1 || element.closest('.chips, input, textarea, select, .no-swipe')) {
        start = null;
        return;
      }
      start = {x: event.touches[0].clientX, y: event.touches[0].clientY};
      axis = null;
      dx = 0;
      samples = [{x: start.x, t: performance.now()}];
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const x = event.touches[0].clientX;
      dx = x - start.x;
      const dy = event.touches[0].clientY - start.y;
      if (!axis && Math.hypot(dx, dy) > 8) {
        axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        if (axis === 'x' && slotRef.current) slotRef.current.style.willChange = 'transform, opacity';
      }
      if (axis !== 'x') return;
      event.preventDefault();
      samples.push({x, t: performance.now()});
      if (samples.length > 5) samples.shift();
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onEnd = () => {
      if (!start) return;
      start = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      const slot = slotRef.current;
      if (axis !== 'x' || !slot) return;
      const first = samples[0], last = samples[samples.length - 1];
      const velocity = (last.x - first.x) / Math.max(1, last.t - first.t);
      const goal = target();
      const commit = goal && (Math.abs(dx) > width() * 0.28 || (Math.abs(velocity) > 0.35 && Math.sign(velocity) === Math.sign(dx)));
      const from = slot.style.transform || 'translate3d(0, 0, 0)';
      const fromOpacity = slot.style.opacity || '1';
      if (!commit) {
        // Spring back to the middle.
        const back = slot.animate([{transform: from, opacity: fromOpacity}, {transform: 'translate3d(0, 0, 0)', opacity: 1}],
          {duration: 260, easing: 'cubic-bezier(0.25, 1, 0.5, 1)'});
        settle(slot);
        back.onfinish = () => settle(slot);
        return;
      }
      // Carry on in the swipe direction, then show the next screen.
      busy = true;
      const exit = Math.sign(dx) * width() * 0.45;
      const remaining = Math.max(90, Math.min(180, (width() - Math.abs(dx)) / Math.max(0.6, Math.abs(velocity))));
      const out = slot.animate([{transform: from, opacity: fromOpacity}, {transform: `translate3d(${exit}px, 0, 0)`, opacity: 0}],
        {duration: remaining, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards'});
      out.onfinish = () => {
        busy = false;
        const {select: go, openPage: open} = current.current;
        if (goal === 'back') open('');
        else go(goal as Tab);
        settle(slot);
        out.cancel();
      };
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
        <div key={screenKey} ref={slotRef} className="screen-slot">
          {tab === 'home' && <Home state={home} setState={next => setHome(current => ({...current, ...next}))} openProfile={() => select('profile')} />}
          {tab === 'stats' && <Stats state={stats} setState={next => setStats(current => ({...current, ...next}))} />}
          {tab === 'accounts' && <Accounts />}
          {tab === 'budget' && <Budget month={budgetMonth} setMonth={setBudgetMonth} />}
          {tab === 'profile' && <Profile page={profilePage} setPage={openPage} />}
        </div>
      </main>
      {(tab === 'home' || tab === 'stats') && (
        <button type="button" className="fab" aria-label={t('Thêm giao dịch')} onClick={add}><Plus size={30} strokeWidth={2.6} /></button>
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
