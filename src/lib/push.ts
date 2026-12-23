import {api} from './api';
import {lang} from '../i18n';
import {detectPlatform} from './platform';

export interface PushSettings {publicKey: string; reminderHour: number | null; budgetAlerts: boolean; devices: number; nudges: boolean; nudgeCalledAt: number | null; nudgeLinkAt: number | null; nudgeSilent: boolean}

/** Why this device cannot get notifications, or null when it can. */
export function pushUnavailable(): 'ios-browser' | 'unsupported' | null {
  const platform = detectPlatform();
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // iPhone only allows web push for apps opened from the Home Screen (iOS 16.4 and later).
  if (platform.kind === 'ios-safari' || platform.kind === 'ios-other' || (platform.kind === 'in-app' && platform.ios)) return 'ios-browser';
  return supported ? null : 'unsupported';
}

/** Minutes east of UTC, the way the server stores it. */
export const tzOffset = () => -new Date().getTimezoneOffset();

const toBytes = (base64url: string) => {
  const binary = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
};

async function registration(): Promise<ServiceWorkerRegistration> {
  const ready = navigator.serviceWorker.ready;
  const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), 8000));
  return Promise.race([ready, timeout]);
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushUnavailable()) return null;
  try {
    return await (await registration()).pushManager.getSubscription();
  } catch {
    return null;
  }
}

/** Asks for permission, subscribes this device and tells the server. */
export async function enablePush(publicKey: string): Promise<'granted' | 'denied'> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const reg = await registration();
  const existing = await reg.pushManager.getSubscription();
  const subscription = existing ?? await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: toBytes(publicKey)});
  await api('/api/push/subscribe', {json: {subscription: subscription.toJSON(), tzOffset: tzOffset(), lang}});
  return 'granted';
}

export async function disablePush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api('/api/push/unsubscribe', {json: {endpoint: subscription.endpoint}}).catch(() => {});
  await subscription.unsubscribe().catch(() => false);
}

/** On launch: re-register this device's subscription so the server has its current endpoint, time zone and language. */
export async function refreshPush() {
  if (pushUnavailable() || Notification.permission !== 'granted') return;
  const subscription = await currentSubscription();
  if (subscription) await api('/api/push/subscribe', {json: {subscription: subscription.toJSON(), tzOffset: tzOffset(), lang}}).catch(() => {});
}
