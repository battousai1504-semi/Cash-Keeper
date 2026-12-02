// Detects where the page is open so the install guide can show the right steps.
export type Platform =
  | {kind: 'installed'}
  | {kind: 'ios-safari'; version: number}
  | {kind: 'ios-other'; browser: string}
  | {kind: 'in-app'; app: string; ios: boolean}
  | {kind: 'android'}
  | {kind: 'desktop'};

const IN_APP: [RegExp, string][] = [
  [/Zalo/i, 'Zalo'], [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook'], [/Messenger/i, 'Messenger'], [/Instagram/i, 'Instagram'],
  [/TikTok|musical_ly|BytedanceWebview/i, 'TikTok'], [/Line\//i, 'LINE'], [/MicroMessenger/i, 'WeChat'], [/Telegram/i, 'Telegram'],
];

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?: boolean}).standalone === true;
}

export function detectPlatform(ua = navigator.userAgent): Platform {
  if (isStandalone()) return {kind: 'installed'};
  // iPadOS reports itself as a Mac; touch support gives it away.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const app = IN_APP.find(([pattern]) => pattern.test(ua));
  if (app) return {kind: 'in-app', app: app[1], ios};
  if (ios) {
    const other = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : /OPiOS|OPT\//.test(ua) ? 'Opera' : '';
    if (other) return {kind: 'ios-other', browser: other};
    // Safari 26 keeps the OS version in the user agent frozen, so read the Safari version instead.
    const version = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? /OS (\d+)_/.exec(ua)?.[1] ?? 18);
    return {kind: 'ios-safari', version};
  }
  if (/Android/i.test(ua)) return {kind: 'android'};
  return {kind: 'desktop'};
}

const SKIP_KEY = 'cashkeeper-install-skip';
export const installSkipped = () => localStorage.getItem(SKIP_KEY) === '1' || new URLSearchParams(location.search).has('app');
export const skipInstall = () => localStorage.setItem(SKIP_KEY, '1');
export const resetInstallSkip = () => localStorage.removeItem(SKIP_KEY);

/** Link that installs the app, carrying the family invite code when there is one. */
export function installLink(invite?: string | null): string {
  const url = new URL('/', location.origin);
  if (invite) url.searchParams.set('invite', invite);
  return url.href;
}

// Android/desktop Chrome hand us an install prompt we can trigger from a button.
interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{outcome: string}> }
let deferred: InstallPromptEvent | null = null;
const waiters = new Set<() => void>();
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferred = event as InstallPromptEvent;
  waiters.forEach(fn => fn());
});
export const canPromptInstall = () => !!deferred;
export const onInstallPrompt = (fn: () => void) => { waiters.add(fn); return () => { waiters.delete(fn); }; };
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const {outcome} = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}
