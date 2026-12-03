import {describe, expect, it} from 'vitest';
import worker from '../worker/index';
import {createD1, createR2} from './d1';

const origin = 'https://cashkeeper.example';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);

function setup(withR2 = true) {
  const env = {DB: createD1(), PHOTOS: withR2 ? createR2() : undefined};
  const call = async (path: string, init: RequestInit & {cookie?: string; json?: unknown} = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.method && init.method !== 'GET') headers.set('origin', headers.get('origin') ?? origin);
    let body = init.body;
    if (init.json !== undefined) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(init.json);
    }
    return worker.fetch(new Request(origin + path, {...init, headers, body}), env as never, {} as ExecutionContext);
  };
  const signup = async (name: string, email: string, extra: Record<string, unknown> = {}) => {
    const response = await call('/api/auth/signup', {method: 'POST', json: {name, email, password: 'mat-khau-123', ...extra}});
    expect(response.status).toBe(200);
    const cookie = response.headers.get('set-cookie')!.split(';')[0];
    const {user} = await response.json() as {user: {id: string; bookId: string}};
    return {cookie, user};
  };
  return {env, call, signup};
}

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'expense', amount: 45000, categoryId: 'cat-food', walletId: 'wallet-cash', date: '2026-11-20', time: '12:30',
  note: 'Phở', createdAt: 1, ...extra,
});

describe('accounts', () => {
  it('signs up with a seeded book, signs in, rejects bad passwords and signs out', async () => {
    const {call, signup} = setup();
    const {cookie, user} = await signup('An', '  AN@example.com ');
    expect((await (await call('/api/me', {cookie})).json() as {user: {email: string}}).user.email).toBe('an@example.com');
    const pull = await (await call('/api/sync?since=0', {cookie})).json() as {records: {kind: string}[]; version: number};
    expect(pull.records.filter(record => record.kind === 'wallet')).toHaveLength(2);
    expect(pull.records.filter(record => record.kind === 'category').length).toBeGreaterThan(10);
    expect((await call('/api/auth/signup', {method: 'POST', json: {name: 'X', email: 'an@example.com', password: 'mat-khau-123'}})).status).toBe(409);
    expect((await call('/api/auth/signin', {method: 'POST', json: {email: 'an@example.com', password: 'sai-mat-khau'}})).status).toBe(401);
    const signedIn = await call('/api/auth/signin', {method: 'POST', json: {email: 'an@example.com', password: 'mat-khau-123'}});
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get('set-cookie')).toMatch(/__Host-sid=.*HttpOnly.*Secure/i);
    expect((await call('/api/auth/signout', {method: 'POST', cookie})).status).toBe(200);
    expect((await (await call('/api/me', {cookie})).json() as {user: unknown}).user).toBeNull();
    expect(user.bookId).toBeTruthy();
  });

  it('rejects cross-origin writes', async () => {
    const {call, signup} = setup();
    const {cookie} = await signup('An', 'an@example.com');
    const response = await call('/api/sync', {method: 'POST', cookie, headers: {origin: 'https://evil.example'}, json: {mutations: []}});
    expect(response.status).toBe(403);
  });
});

describe('sync', () => {
  it('pushes, pulls changes since a version and records deletions', async () => {
    const {call, signup} = setup();
    const {cookie} = await signup('An', 'an@example.com');
    const start = (await (await call('/api/sync?since=0', {cookie})).json() as {version: number}).version;
    const pushed = await call('/api/sync', {method: 'POST', cookie, json: {mutations: [
      {kind: 'entry', id: 'e1', data: entry('e1')}, {kind: 'entry', id: 'e2', data: entry('e2', {amount: 10000})},
    ]}});
    const {version} = await pushed.json() as {version: number};
    expect(version).toBe(start + 1);
    const delta = await (await call(`/api/sync?since=${start}`, {cookie})).json() as {records: {id: string; data: unknown}[]; full: boolean};
    expect(delta.full).toBe(false);
    expect(delta.records.map(record => record.id).sort()).toEqual(['e1', 'e2']);
    await call('/api/sync', {method: 'POST', cookie, json: {mutations: [{kind: 'entry', id: 'e1', data: null}]}});
    const after = await (await call(`/api/sync?since=${version}`, {cookie})).json() as {records: {id: string; data: unknown}[]};
    expect(after.records).toEqual([expect.objectContaining({id: 'e1', data: null})]);
    const full = await (await call('/api/sync?since=0', {cookie})).json() as {records: {id: string}[]};
    expect(full.records.some(record => record.id === 'e1')).toBe(false);
  });

  it('rejects malformed records', async () => {
    const {call, signup} = setup();
    const {cookie} = await signup('An', 'an@example.com');
    for (const data of [entry('e1', {amount: -5}), entry('e1', {date: '2026-02-31'}), entry('other-id'), {id: 'e1'}]) {
      const response = await call('/api/sync', {method: 'POST', cookie, json: {mutations: [{kind: 'entry', id: 'e1', data}]}});
      expect(response.status).toBe(400);
    }
    expect((await call('/api/sync', {method: 'POST', cookie, json: {mutations: [{kind: 'nope', id: 'x', data: null}]}})).status).toBe(400);
  });
});

describe('referral invites', () => {
  it('lets a friend sign up into their own book and keeps books and photos apart', async () => {
    const {call, signup, env} = setup();
    (env as {SIGNUP_CODE?: string}).SIGNUP_CODE = 'Test-Code42';
    expect((await call('/api/auth/signup', {method: 'POST', json: {name: 'X', email: 'x@example.com', password: 'mat-khau-123'}})).status).toBe(403);
    expect((await call('/api/auth/signup', {method: 'POST', json: {name: 'X', email: 'x@example.com', password: 'mat-khau-123', invite: 'SAIMA123'}})).status).toBe(400);
    const an = await signup('An', 'an@example.com', {invite: 'testcode-42'});
    const {invite} = await (await call('/api/invite', {method: 'POST', cookie: an.cookie})).json() as {invite: {code: string}};
    expect((await (await call('/api/invite', {cookie: an.cookie})).json() as {invite: {code: string}}).invite.code).toBe(invite.code);
    const binh = await signup('Bình', 'binh@example.com', {invite: invite.code.toLowerCase()});
    expect(binh.user.bookId).not.toBe(an.user.bookId);

    await call('/api/sync', {method: 'POST', cookie: an.cookie, json: {mutations: [{kind: 'entry', id: 'e1', data: entry('e1')}]}});
    const binhView = await (await call('/api/sync?since=0', {cookie: binh.cookie})).json() as {records: {id: string}[]};
    expect(binhView.records.some(record => record.id === 'e1')).toBe(false);
    expect((await call('/api/photos/p1', {method: 'PUT', cookie: an.cookie, body: JPEG, headers: {'content-type': 'image/jpeg'}})).status).toBe(200);
    expect((await call('/api/photos/p1', {cookie: binh.cookie})).status).toBe(404);
    expect((await call('/api/photos/p1', {method: 'PUT', cookie: binh.cookie, body: JPEG})).status).toBe(409);
    for (const path of ['/api/book', '/api/book/join', '/api/book/leave']) {
      expect((await call(path, {method: 'POST', cookie: an.cookie, json: {}})).status).toBe(404);
    }
  });
});

describe('quick capture shortcut', () => {
  for (const withR2 of [true, false]) {
    it(`stores the screenshot, parses text and classifies through the link (${withR2 ? 'R2' : 'D1'} photos)`, async () => {
      const {call, signup} = setup(withR2);
      const an = await signup('An', 'an@example.com');
      const {url} = await (await call('/api/shortcut', {method: 'POST', cookie: an.cookie})).json() as {url: string};
      const form = new FormData();
      form.append('text', 'Chuyển tiền thành công\nSố tiền\n70.000 VND\nNội dung: tra sua\nThời gian 21/11/2026 08:15');
      form.append('photo', new File([PNG], 'shot.png', {type: 'image/png'}));
      const response = await call(new URL(url).pathname + new URL(url).search, {method: 'POST', body: form});
      expect(response.status).toBe(200);
      const link = new URL(await response.text());
      expect(link.pathname).toMatch(/^\/q\//);
      const id = link.pathname.slice(3);
      const key = link.hash.slice(1);

      const pulled = await (await call('/api/sync?since=0', {cookie: an.cookie})).json() as {records: {kind: string; data: {amount: number; note: string; date: string}}[]};
      const inbox = pulled.records.find(record => record.kind === 'inbox')!;
      expect(inbox.data).toMatchObject({amount: 70000, note: 'tra sua', date: '2026-11-21'});

      expect((await call(`/api/quick/${id}`, {headers: {'x-quick-key': 'x'.repeat(43)}})).status).toBe(404);
      const view = await (await call(`/api/quick/${id}`, {headers: {'x-quick-key': key}})).json() as {inbox: {amount: number}; categories: unknown[]};
      expect(view.inbox.amount).toBe(70000);
      expect(view.categories.length).toBeGreaterThan(5);
      expect((await call(`/api/quick/${id}/photo`, {headers: {'x-quick-key': key}})).headers.get('content-type')).toBe('image/png');
      expect((await call(`/api/quick/${id}/photo?v=thumb`, {method: 'PUT', body: JPEG, headers: {'x-quick-key': key}})).status).toBe(200);

      const saved = await call(`/api/quick/${id}`, {method: 'POST', headers: {'x-quick-key': key},
        json: {type: 'expense', amount: 70000, categoryId: 'cat-coffee', walletId: 'wallet-bank', date: '2026-11-21', time: '08:15', note: 'Trà sữa'}});
      expect(saved.status).toBe(200);
      const after = await (await call('/api/sync?since=0', {cookie: an.cookie})).json() as {records: {kind: string; data: {photoId?: string; categoryId?: string}}[]};
      expect(after.records.some(record => record.kind === 'inbox')).toBe(false);
      const created = after.records.find(record => record.kind === 'entry')!;
      expect(created.data.categoryId).toBe('cat-coffee');
      expect((await call(`/api/photos/${created.data.photoId}?v=thumb`, {cookie: an.cookie})).headers.get('content-type')).toBe('image/jpeg');
      expect((await call(`/api/quick/${id}`, {headers: {'x-quick-key': key}})).status).toBe(404);
    });
  }

  it('lists recent items for repeat-scan warnings and lets a repeat be discarded', async () => {
    const {call, signup} = setup();
    const an = await signup('An', 'an@example.com');
    const {url} = await (await call('/api/shortcut', {method: 'POST', cookie: an.cookie})).json() as {url: string};
    const path = new URL(url).pathname + new URL(url).search;
    const scan = async () => {
      const form = new FormData();
      form.append('text', 'Chuyển tiền thành công\nSố tiền\n45.000 VND');
      form.append('photo', new File([PNG], 'shot.png', {type: 'image/png'}));
      const link = new URL(await (await call(path, {method: 'POST', body: form})).text());
      return {id: link.pathname.slice(3), key: link.hash.slice(1)};
    };
    const first = await scan();
    const second = await scan();
    const view = await (await call(`/api/quick/${second.id}`, {headers: {'x-quick-key': second.key}})).json() as {recent: {kind: string; amount: number}[]};
    expect(view.recent).toEqual([expect.objectContaining({kind: 'inbox', amount: 45000})]);

    expect((await call(`/api/quick/${second.id}`, {method: 'DELETE', headers: {'x-quick-key': 'x'.repeat(43)}})).status).toBe(404);
    expect((await call(`/api/quick/${second.id}`, {method: 'DELETE', headers: {'x-quick-key': second.key}})).status).toBe(200);
    const pulled = await (await call('/api/sync?since=0', {cookie: an.cookie})).json() as {records: {kind: string; id: string; data: unknown}[]};
    expect(pulled.records.filter(record => record.kind === 'inbox' && record.data).map(record => record.id)).toEqual([first.id]);
    expect((await call(`/api/quick/${second.id}`, {headers: {'x-quick-key': second.key}})).status).toBe(404);
  });

  it('rejects unknown or revoked tokens', async () => {
    const {call, signup} = setup();
    const an = await signup('An', 'an@example.com');
    const {url} = await (await call('/api/shortcut', {method: 'POST', cookie: an.cookie})).json() as {url: string};
    await call('/api/shortcut', {method: 'DELETE', cookie: an.cookie});
    const path = new URL(url).pathname + new URL(url).search;
    expect((await call(path, {method: 'POST', body: 'Số tiền 10.000đ'})).status).toBe(401);
    expect((await call('/api/quick?t=short', {method: 'POST', body: 'x'})).status).toBe(401);
  });
});

describe('recovery codes', () => {
  it('resets a forgotten password with the code, then rotates it', async () => {
    const {call} = setup();
    const created = await call('/api/auth/signup', {method: 'POST', json: {name: 'An', email: 'an@example.com', password: 'mat-khau-123'}});
    const {recoveryCode, user} = await created.json() as {recoveryCode: string; user: {hasRecovery: boolean}};
    const oldCookie = created.headers.get('set-cookie')!.split(';')[0];
    expect(recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    expect(user.hasRecovery).toBe(true);

    const recover = (code: string, password = 'mat-khau-moi-456') =>
      call('/api/auth/recover', {method: 'POST', json: {email: 'AN@example.com', code, password}});
    expect((await recover('AAAA-BBBB-CCCC-DDDD')).status).toBe(400);
    const ok = await recover(recoveryCode.toLowerCase().replace(/-/g, ' '));
    expect(ok.status).toBe(200);
    const {recoveryCode: next} = await ok.json() as {recoveryCode: string};
    expect(next).not.toBe(recoveryCode);
    expect((await (await call('/api/me', {cookie: oldCookie})).json() as {user: unknown}).user).toBeNull();
    expect((await call('/api/auth/signin', {method: 'POST', json: {email: 'an@example.com', password: 'mat-khau-123'}})).status).toBe(401);
    const signedIn = await call('/api/auth/signin', {method: 'POST', json: {email: 'an@example.com', password: 'mat-khau-moi-456'}});
    expect(signedIn.status).toBe(200);
    expect((await recover(recoveryCode)).status).toBe(400);

    const cookie = signedIn.headers.get('set-cookie')!.split(';')[0];
    expect((await call('/api/me/recovery', {method: 'POST', cookie, json: {password: 'sai'}})).status).toBe(400);
    const rotated = await call('/api/me/recovery', {method: 'POST', cookie, json: {password: 'mat-khau-moi-456'}});
    const {recoveryCode: third} = await rotated.json() as {recoveryCode: string};
    expect((await recover(next)).status).toBe(400);
    expect((await recover(third, 'mat-khau-thu-ba-789')).status).toBe(200);
  });
});
