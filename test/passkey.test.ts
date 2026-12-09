import {describe, expect, it} from 'vitest';
import worker from '../worker/index';
import {base64url} from '../worker/lib';
import {derToRaw} from '../worker/webauthn';
import {createD1, createR2} from './d1';

const origin = 'https://cashkeeper.example';
const encoder = new TextEncoder();

function setup() {
  const env = {DB: createD1(), PHOTOS: createR2()};
  const call = async (path: string, init: {method?: string; cookie?: string; json?: unknown; origin?: string} = {}) => {
    const headers = new Headers({'cf-connecting-ip': `10.1.${Math.floor(Math.random() * 250)}.1`});
    if (init.cookie) headers.set('cookie', init.cookie);
    const method = init.method ?? (init.json !== undefined ? 'POST' : 'GET');
    if (method !== 'GET') headers.set('origin', init.origin ?? origin);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    return worker.fetch(new Request(origin + path, {method, headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined}), env as never, {} as ExecutionContext);
  };
  return {env, call};
}

// Just enough CBOR to build what an authenticator sends.
type Item = number | string | Uint8Array | Item[] | Map<Item, Item>;
function cbor(value: Item): Uint8Array {
  const head = (major: number, length: number): number[] => length < 24 ? [major << 5 | length]
    : length < 256 ? [major << 5 | 24, length] : [major << 5 | 25, length >> 8, length & 255];
  if (typeof value === 'number') return Uint8Array.from(value >= 0 ? head(0, value) : head(1, -1 - value));
  if (typeof value === 'string') { const bytes = encoder.encode(value); return Uint8Array.from([...head(3, bytes.length), ...bytes]); }
  if (value instanceof Uint8Array) return Uint8Array.from([...head(2, value.length), ...value]);
  if (Array.isArray(value)) return Uint8Array.from([...head(4, value.length), ...value.flatMap(item => [...cbor(item)])]);
  return Uint8Array.from([...head(5, value.size), ...[...value].flatMap(([key, item]) => [...cbor(key), ...cbor(item)])]);
}
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap(part => [...part]));
const sha = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));
const u32 = (value: number) => Uint8Array.from([value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255]);

/** Raw r||s → DER, the way authenticators encode ECDSA signatures. */
function toDer(raw: Uint8Array): Uint8Array {
  const int = (bytes: Uint8Array) => {
    let value = [...bytes];
    while (value.length > 1 && value[0] === 0 && value[1] < 128) value = value.slice(1);
    if (value[0] >= 128) value = [0, ...value];
    return [2, value.length, ...value];
  };
  const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

/** A phone's passkey: creates the credential and signs sign-in challenges like Face ID would. */
async function authenticator(rpId = 'cashkeeper.example') {
  const keys = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer);
  const credentialId = crypto.getRandomValues(new Uint8Array(20));
  const id = base64url(credentialId);
  let counter = 0;
  return {
    id,
    async create(challenge: string, page = origin) {
      const clientDataJSON = encoder.encode(JSON.stringify({type: 'webauthn.create', challenge, origin: page, crossOrigin: false}));
      const coseKey = new Map<Item, Item>([[1, 2], [3, -7], [-1, 1], [-2, raw.slice(1, 33)], [-3, raw.slice(33)]]);
      const authData = concat(await sha(encoder.encode(rpId)), Uint8Array.of(0x45), u32(0), new Uint8Array(16),
        Uint8Array.of(0, credentialId.length), credentialId, cbor(coseKey));
      const attestationObject = cbor(new Map<Item, Item>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return {id, rawId: id, type: 'public-key', response: {clientDataJSON: base64url(clientDataJSON), attestationObject: base64url(attestationObject)}};
    },
    async get(challenge: string, options: {page?: string; count?: number; flags?: number} = {}) {
      counter = options.count ?? counter;
      const clientDataJSON = encoder.encode(JSON.stringify({type: 'webauthn.get', challenge, origin: options.page ?? origin}));
      const authData = concat(await sha(encoder.encode(rpId)), Uint8Array.of(options.flags ?? 0x05), u32(counter));
      const signature = new Uint8Array(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, keys.privateKey, concat(authData, await sha(clientDataJSON))));
      return {id, rawId: id, type: 'public-key', response: {
        clientDataJSON: base64url(clientDataJSON), authenticatorData: base64url(authData), signature: base64url(toDer(signature)), userHandle: null,
      }};
    },
  };
}

async function signup(call: ReturnType<typeof setup>['call']) {
  const response = await call('/api/auth/signup', {json: {name: 'An', email: `an${Math.random()}@example.com`, password: 'mat-khau-123'}});
  return response.headers.get('set-cookie')!.split(';')[0];
}

async function addPasskey(call: ReturnType<typeof setup>['call'], cookie: string, phone: Awaited<ReturnType<typeof authenticator>>) {
  const options = await (await call('/api/passkeys/options', {cookie, json: {}})).json() as {challenge: string; rp: {id: string}; user: {name: string}; excludeCredentials: unknown[]};
  return {options, response: await call('/api/passkeys', {cookie, json: {credential: await phone.create(options.challenge), name: 'iPhone'}})};
}
const loginChallenge = async (call: ReturnType<typeof setup>['call']) => (await (await call('/api/auth/passkey/options', {json: {}})).json() as {challenge: string}).challenge;

describe('passkeys', () => {
  it('adds a passkey and signs in with it, without email or password', async () => {
    const {call} = setup();
    const cookie = await signup(call);
    const phone = await authenticator();
    const {options, response} = await addPasskey(call, cookie, phone);
    expect(options.rp.id).toBe('cashkeeper.example');
    expect(response.status).toBe(200);
    expect((await response.json() as {passkeys: {name: string}[]}).passkeys).toMatchObject([{name: 'iPhone'}]);

    const signin = await call('/api/auth/passkey', {json: {credential: await phone.get(await loginChallenge(call))}});
    expect(signin.status).toBe(200);
    const session = signin.headers.get('set-cookie')!.split(';')[0];
    const me = await (await call('/api/me', {cookie: session})).json() as {user: {name: string}};
    expect(me.user.name).toBe('An');
    // The same device cannot be added twice.
    expect((await (await call('/api/passkeys/options', {cookie, json: {}})).json() as {excludeCredentials: unknown[]}).excludeCredentials).toHaveLength(1);
  });

  it('refuses replays, other sites, forged signatures and borrowed challenges', async () => {
    const {call} = setup();
    const cookie = await signup(call);
    const phone = await authenticator();
    await addPasskey(call, cookie, phone);

    const used = await phone.get(await loginChallenge(call));
    expect((await call('/api/auth/passkey', {json: {credential: used}})).status).toBe(200);
    expect((await call('/api/auth/passkey', {json: {credential: used}})).status).toBe(400);

    expect((await call('/api/auth/passkey', {json: {credential: await phone.get(await loginChallenge(call), {page: 'https://evil.example'})}})).status).toBe(401);
    expect((await call('/api/auth/passkey', {json: {credential: await phone.get(await loginChallenge(call), {flags: 0x01})}})).status).toBe(401);

    const forged = await phone.get(await loginChallenge(call));
    const bad = Uint8Array.from(atob(forged.response.signature.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    bad[bad.length - 1] ^= 1;
    expect((await call('/api/auth/passkey', {json: {credential: {...forged, response: {...forged.response, signature: base64url(bad)}}}})).status).toBe(401);

    // A challenge handed out for adding a passkey cannot be used to sign in.
    const {challenge} = await (await call('/api/passkeys/options', {cookie, json: {}})).json() as {challenge: string};
    expect((await call('/api/auth/passkey', {json: {credential: await phone.get(challenge)}})).status).toBe(400);
    // Another site's passkey (different rpId) is refused when added.
    const stranger = await authenticator('evil.example');
    expect((await addPasskey(call, cookie, stranger)).response.status).toBe(400);
  });

  it('rejects a counter that goes backwards and forgets deleted passkeys', async () => {
    const {call} = setup();
    const cookie = await signup(call);
    const key = await authenticator();
    await addPasskey(call, cookie, key);
    expect((await call('/api/auth/passkey', {json: {credential: await key.get(await loginChallenge(call), {count: 5})}})).status).toBe(200);
    expect((await call('/api/auth/passkey', {json: {credential: await key.get(await loginChallenge(call), {count: 3})}})).status).toBe(401);

    expect((await (await call(`/api/passkeys/${key.id}`, {method: 'DELETE', cookie})).json() as {passkeys: unknown[]}).passkeys).toEqual([]);
    expect((await call('/api/auth/passkey', {json: {credential: await key.get(await loginChallenge(call), {count: 9})}})).status).toBe(401);
  });

  it('converts DER signatures with and without padding bytes', () => {
    const raw = Uint8Array.from({length: 64}, (_, index) => index === 0 ? 0 : index === 32 ? 200 : index);
    expect([...derToRaw(toDer(raw))]).toEqual([...raw]);
  });
});
