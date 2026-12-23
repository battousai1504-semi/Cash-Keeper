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

  it('skips books that have not changed since the last budget check', async () => {
    const {env, call} = setup();
    const {cookie} = await signup(call);
    const phone = await device();
    await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: phone.subscription, tzOffset: 420}});
    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'budget', id: 'b1', data: {id: 'b1', month: '2026-12', categoryId: '', amount: 1_000_000}},
      {kind: 'entry', id: 'e1', data: {id: 'e1', type: 'expense', amount: 500_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-02', time: '', note: '', createdAt: 1}},
    ]}});
    const queries: string[] = [];
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = ((sql: string) => { queries.push(sql); return prepare(sql); }) as typeof env.DB.prepare;
    const entryReads = () => queries.filter(sql => sql.includes("kind = 'entry'")).length;
    capturePushes();

    const morning = Date.UTC(2026, 11, 4, 3, 0); // 10:00 local
    expect(await runReminders(env as never, morning)).toBe(0);
    expect(entryReads()).toBe(1);
    expect(await runReminders(env as never, morning + 3600_000)).toBe(0);
    expect(entryReads()).toBe(1);
    // Turning alerts back on looks at the budget again even though nothing changed.
    await call('/api/push', {method: 'PATCH', cookie, json: {budgetAlerts: true}});
    expect(await runReminders(env as never, morning + 2 * 3600_000)).toBe(0);
    expect(entryReads()).toBe(2);
    // A new entry pushes spending to 85%.
    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'entry', id: 'e2', data: {id: 'e2', type: 'expense', amount: 350_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-04', time: '', note: '', createdAt: 2}},
    ]}});
    expect(await runReminders(env as never, morning + 3 * 3600_000)).toBe(1);

    const {results: plan} = await env.DB.prepare(`EXPLAIN QUERY PLAN SELECT data FROM records WHERE book_id = ? AND kind = 'entry'
      AND json_extract(data, '$.date') BETWEEN ? AND ?`).bind('b', '2026-12-01', '2026-12-31').all();
    expect(JSON.stringify(plan)).toContain('records_entry_date');
  });

  it('reminds after leaving a banking app, but not at night, right after recording, or too often', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    try {
      const start = Date.UTC(2026, 11, 9, 3, 0); // 10:00 in Vietnam
      vi.setSystemTime(start);
      const {call} = setup();
      const {cookie} = await signup(call);
      const phone = await device();
      await call('/api/push/subscribe', {method: 'POST', cookie, json: {subscription: phone.subscription, tzOffset: 420, lang: 'vi'}});
      const {token} = await (await call('/api/shortcut', {method: 'POST', cookie})).json() as {token: string};
      const nudge = async (minutes: number) => {
        vi.setSystemTime(start + minutes * 60_000);
        return (await call(`/api/nudge?t=${token}`)).json() as Promise<{sent: number; skipped?: string}>;
      };
      const sent = capturePushes();

      expect(await nudge(5)).toEqual({sent: 0, skipped: 'recent-activity'}); // just signed up and set things up
      expect(await nudge(15)).toEqual({sent: 1});
      expect(await phone.decrypt(sent[0].body)).toMatchObject({title: 'Vừa giao dịch xong?', url: '/?add=1'});
      expect(await nudge(20)).toEqual({sent: 0, skipped: 'cooldown'});

      vi.setSystemTime(start + 50 * 60_000);
      await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
        {kind: 'entry', id: 'e1', data: {id: 'e1', type: 'expense', amount: 50_000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-12-09', time: '', note: '', createdAt: 1}},
      ]}});
      expect(await nudge(52)).toEqual({sent: 0, skipped: 'recent-activity'});
      expect(await nudge(65)).toEqual({sent: 1});

      await call('/api/push', {method: 'PATCH', cookie, json: {nudges: false}});
      expect(await nudge(120)).toEqual({sent: 0, skipped: 'off'});
      const settings = await (await call('/api/push', {cookie})).json() as {nudges: boolean; nudgeCalledAt: number};
      expect(settings).toMatchObject({nudges: false, nudgeCalledAt: start + 120 * 60_000});
      await call('/api/push', {method: 'PATCH', cookie, json: {nudges: true}});
      expect(await nudge(14 * 60)).toEqual({sent: 0, skipped: 'night'}); // 00:00 in Vietnam

      expect((await call('/api/nudge?t=' + 'x'.repeat(32))).status).toBe(401);
      expect((await call('/api/push/test', {method: 'POST', cookie, json: {kind: 'nudge', lang: 'en'}})).status).toBe(200);
      expect(await phone.decrypt(sent[sent.length - 1].body)).toMatchObject({title: 'Just made a payment?'});
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives the reminder its own link, so renewing the quick-scan link does not break it', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    try {
      const start = Date.UTC(2026, 11, 9, 3, 0);
      vi.setSystemTime(start);
      const {call} = setup();
      const {cookie} = await signup(call);
      const create = async (path: string) => (await (await call(path, {method: 'POST', cookie})).json() as {token: string}).token;
      const status = async (path: string) => (await call(path)).status;
      const settings = async () => await (await call('/api/push', {cookie})).json() as {nudgeSilent: boolean; nudgeLinkAt: number | null};

      // An automation from before the split uses the quick-scan token, and survives a new quick-scan link.
      const shared = await create('/api/shortcut');
      expect((await settings()).nudgeSilent).toBe(false); // never set up: nothing to warn about
      expect(await status(`/api/nudge?t=${shared}`)).toBe(200);
      await create('/api/shortcut');
      expect(await status(`/api/nudge?t=${shared}`)).toBe(200);
      expect((await call(`/api/quick?t=${shared}`, {method: 'POST', json: {text: 'x'}})).status).toBe(401);

      // Its own link replaces that one, cannot add anything to the book, and is independent of the scan link.
      const own = await create('/api/shortcut/nudge');
      expect(await status(`/api/nudge?t=${shared}`)).toBe(401);
      expect((await call(`/api/quick?t=${own}`, {method: 'POST', json: {text: 'x'}})).status).toBe(401);
      await create('/api/shortcut');
      expect(await status(`/api/nudge?t=${own}`)).toBe(200);

      vi.setSystemTime(start + 6 * 86400_000);
      expect((await settings()).nudgeSilent).toBe(false);
      vi.setSystemTime(start + 8 * 86400_000);
      expect((await settings()).nudgeSilent).toBe(true);
      expect(await status(`/api/nudge?t=${own}`)).toBe(200);
      expect((await settings()).nudgeSilent).toBe(false);
    } finally {
      vi.useRealTimers();
    }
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
