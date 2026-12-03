import {afterEach, describe, expect, it, vi} from 'vitest';
import worker from '../worker/index';
import {runReminders, localTime, budgetAlert} from '../worker/reminders';
import {resetVapidCache} from '../worker/push';
import {base64url, fromBase64url} from '../worker/lib';
import {createD1, createR2} from './d1';

const origin = 'https://cashkeeper.example';
const encoder = new TextEncoder();

function setup() {
  resetVapidCache();
  const env = {DB: createD1(), PHOTOS: createR2()};
  const call = async (path: string, init: RequestInit & {cookie?: string; json?: unknown} = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.method && init.method !== 'GET') headers.set('origin', origin);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    return worker.fetch(new Request(origin + path, {...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body}), env as never, {} as ExecutionContext);
  };
  return {env, call};
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, key, length * 8));
}
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap(part => [...part]));

/** A browser's side of a push subscription, able to decrypt what the server sends. */
async function device() {
  const keys = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']) as CryptoKeyPair;
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const endpoint = `https://web.push.apple.com/QH${crypto.randomUUID()}`;
  return {
    subscription: {endpoint, keys: {p256dh: base64url(publicKey), auth: base64url(auth)}},
    async decrypt(body: Uint8Array) {
      const salt = body.slice(0, 16);
      const idLength = body[20];
      const serverPublic = body.slice(21, 21 + idLength);
      const serverKey = await crypto.subtle.importKey('raw', serverPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: serverKey}, keys.privateKey, 256));
      const ikm = await hkdf(auth, shared, concat(encoder.encode('WebPush: info\0'), publicKey, serverPublic), 32);
      const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
      const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
      const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: nonce}, key, body.slice(21 + idLength)));
      expect(plain[plain.length - 1]).toBe(2);
      return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
    },
  };
}

/** Captures requests to push services instead of sending them. */
function capturePushes(status = 201) {
  const sent: {url: string; headers: Headers; body: Uint8Array}[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({url, headers: new Headers(init.headers), body: new Uint8Array(init.body as Uint8Array)});
    return new Response(null, {status});
  });
  return sent;
}

async function signup(call: ReturnType<typeof setup>['call']) {
  const response = await call('/api/auth/signup', {method: 'POST', json: {name: 'An', email: `an${Math.random()}@example.com`, password: 'mat-khau-123'}});
  const {user} = await response.json() as {user: {id: string}};
  return {cookie: response.headers.get('set-cookie')!.split(';')[0], userId: user.id};
}

afterEach(() => vi.unstubAllGlobals());

describe('web push', () => {
  it('subscribes a device and delivers an encrypted, VAPID-signed notification', async () => {
    const {call} = setup();
    const {cookie} = await signup(call);
    const info = await (await call('/api/push', {cookie})).json() as {publicKey: string; devices: number};
    expect(fromBase64url(info.publicKey)).toHaveLength(65);
    expect(info.devices).toBe(0);

    const phone = await device();
    expect((await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: {...phone.subscription, endpoint: 'https://evil.example/x'}}})).status).toBe(400);
    expect((await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: phone.subscription, tzOffset: 420, lang: 'vi'}})).status).toBe(200);
    expect((await (await call('/api/push', {cookie})).json() as {devices: number}).devices).toBe(1);

    const sent = capturePushes();
    expect((await call('/api/push/test', {method: 'POST', cookie, json: {lang: 'en'}})).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(phone.subscription.endpoint);
    expect(sent[0].headers.get('content-encoding')).toBe('aes128gcm');
    const [jwt, key] = sent[0].headers.get('authorization')!.replace('vapid t=', '').split(', k=');
    expect(key).toBe(info.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(fromBase64url(jwt.split('.')[1])));
    expect(claims).toMatchObject({aud: 'https://web.push.apple.com', sub: origin});
    const publicKey = await crypto.subtle.importKey('raw', fromBase64url(key), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']);
    const [header, payload, signature] = jwt.split('.');
    expect(await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, publicKey, fromBase64url(signature), encoder.encode(`${header}.${payload}`))).toBe(true);
    expect(await phone.decrypt(sent[0].body)).toMatchObject({title: 'CashKeeper', body: 'Notifications are working.'});
  });

  it('forgets subscriptions the push service no longer knows', async () => {
    const {call} = setup();
    const {cookie} = await signup(call);
    const phone = await device();
    await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: phone.subscription}});
    capturePushes(410);
    expect((await call('/api/push/test', {method: 'POST', cookie, json: {}})).status).toBe(400);
    expect((await (await call('/api/push', {cookie})).json() as {devices: number}).devices).toBe(0);
  });

  it('sends the evening reminder once at the chosen local hour, then budget alerts once per level', async () => {
    const {env, call} = setup();
    const {cookie} = await signup(call);
    const phone = await device();
    await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: phone.subscription, tzOffset: 420, lang: 'vi'}});
    expect((await call('/api/push', {method: 'PATCH', cookie, json: {reminderHour: 21, budgetAlerts: true}})).status).toBe(200);
    expect((await call('/api/push', {method: 'PATCH', cookie, json: {reminderHour: 30}})).status).toBe(400);
    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'budget', id: 'b1', data: {id: 'b1', month: '2026-12', categoryId: '', amount: 1_000_000}},
      {kind: 'entry', id: 'e1', data: {id: 'e1', type: 'expense', amount: 500_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-02', time: '', note: '', createdAt: 1}},
    ]}});

    // 14:00 UTC is 21:00 in Vietnam.
    const evening = Date.UTC(2026, 11, 3, 14, 0);
    expect(localTime(evening, 420)).toEqual({day: '2026-12-03', hour: 21});
    const sent = capturePushes();
    expect(await runReminders(env as never, evening)).toBe(1);
    expect(await phone.decrypt(sent[0].body)).toMatchObject({title: 'Hôm nay tiêu gì chưa?', url: '/?add=1'});
    expect((await phone.decrypt(sent[0].body)).body).toContain('Còn 500.000đ cho 29 ngày.');
    expect(await runReminders(env as never, evening + 60_000)).toBe(0);

    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'entry', id: 'e2', data: {id: 'e2', type: 'expense', amount: 350_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-03', time: '', note: '', createdAt: 2}},
    ]}});
    const morning = Date.UTC(2026, 11, 4, 2, 0); // 09:00 local
    expect(await runReminders(env as never, morning)).toBe(1);
    expect(await phone.decrypt(sent[1].body)).toMatchObject({title: 'Ngân sách tháng: đã dùng 85%'});
    expect(await runReminders(env as never, morning + 3600_000)).toBe(0);
    // Late at night nothing is sent, even after going over.
    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'entry', id: 'e3', data: {id: 'e3', type: 'expense', amount: 200_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-04', time: '', note: '', createdAt: 3}},
    ]}});
    expect(await runReminders(env as never, Date.UTC(2026, 11, 4, 17, 0))).toBe(0);
    expect(await runReminders(env as never, Date.UTC(2026, 11, 5, 1, 0))).toBe(1);
    expect(await phone.decrypt(sent[2].body)).toMatchObject({title: 'Ngân sách tháng: đã vượt hạn mức'});
  });

  it('announces category limits and starts over each month', () => {
    const budgets = [{id: 'c', month: '2026-11', categoryId: 'cat-coffee', amount: 100_000}];
    const entries = [{id: 'x', type: 'expense' as const, amount: 120_000, categoryId: 'cat-coffee', walletId: 'w', date: '2026-12-01', time: '', note: '', createdAt: 1}];
    const categories = [{id: 'cat-coffee', name: 'Coffee', emoji: '☕', type: 'expense' as const, color: '#000'}];
    const first = budgetAlert('en', '2026-12', entries, budgets, categories, '2026-11:cat-coffee:2');
    expect(first?.message.title).toBe('Coffee: over the limit');
    expect(budgetAlert('en', '2026-12', entries, budgets, categories, first!.mark)).toBeNull();
  });
});
