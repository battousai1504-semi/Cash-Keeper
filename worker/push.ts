// Web Push without libraries: VAPID (RFC 8292) signing and aes128gcm payload encryption (RFC 8291),
// all with WebCrypto so it runs on Cloudflare Workers.
import {base64url, fromBase64url, now, type Bindings} from './lib';

export interface PushSubscriptionRow {endpoint: string; user_id: string; p256dh: string; auth: string}
export interface PushMessage {title: string; body: string; url?: string; tag?: string}

/** Push services browsers use. Subscriptions pointing anywhere else are refused. */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && PUSH_HOSTS.some(pattern => pattern.test(url.hostname));
  } catch {
    return false;
  }
}

interface Vapid {publicKey: string; privateJwk: JsonWebKey}
let cachedVapid: Vapid | null = null;

/** The server's VAPID key pair, generated once and kept in D1 so no secret has to be configured. */
export async function vapidKeys(env: Bindings): Promise<Vapid> {
  if (cachedVapid) return cachedVapid;
  const row = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first<{value: string}>();
  if (row) return (cachedVapid = JSON.parse(row.value) as Vapid);
  const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']) as CryptoKeyPair;
  const created: Vapid = {
    publicKey: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer)),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey,
  };
  // Two requests racing here keep whichever pair was stored first.
  await env.DB.prepare("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('vapid', ?)").bind(JSON.stringify(created)).run();
  const stored = await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'vapid'").first<{value: string}>();
  return (cachedVapid = JSON.parse(stored!.value) as Vapid);
}
export const resetVapidCache = () => { cachedVapid = null; };

const encoder = new TextEncoder();
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, key, length * 8));
}

/** Encrypts a payload for one subscription (RFC 8291, single aes128gcm record). */
export async function encryptPayload(payload: Uint8Array, p256dh: string, authSecret: string): Promise<Uint8Array> {
  const clientPublic = fromBase64url(p256dh);
  const auth = fromBase64url(authSecret);
  const local = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']) as CryptoKeyPair;
  const localPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey) as ArrayBuffer);
  const clientKey = await crypto.subtle.importKey('raw', clientPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    // Standard WebCrypto field name; the Workers type definitions spell it $public.
    {name: 'ECDH', public: clientKey} as unknown as SubtleCryptoDeriveKeyAlgorithm, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(encoder.encode('WebPush: info\0'), clientPublic, localPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // A 0x02 delimiter marks the last (and only) record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce}, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = localPublic.length;
  return concat(header, localPublic, sealed);
}

async function vapidHeader(env: Bindings, endpoint: string, subject: string): Promise<string> {
  const {publicKey, privateJwk} = await vapidKeys(env);
  const key = await crypto.subtle.importKey('jwk', privateJwk, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const part = (value: object) => base64url(encoder.encode(JSON.stringify(value)));
  const unsigned = `${part({typ: 'JWT', alg: 'ES256'})}.${part({aud: new URL(endpoint).origin, exp: Math.floor(now() / 1000) + 12 * 3600, sub: subject})}`;
  const signature = new Uint8Array(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, encoder.encode(unsigned)));
  return `vapid t=${unsigned}.${base64url(signature)}, k=${publicKey}`;
}

/** Sends one notification. Returns false when the subscription is gone and should be forgotten. */
export async function sendPush(env: Bindings, subscription: PushSubscriptionRow, message: PushMessage): Promise<boolean> {
  const subject = (await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'origin'").first<{value: string}>())?.value
    ?? 'https://cashkeeper.app';
  const body = await encryptPayload(encoder.encode(JSON.stringify(message)), subscription.p256dh, subscription.auth);
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidHeader(env, subscription.endpoint, subject),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(12 * 3600),
      urgency: 'normal',
      ...(message.tag ? {topic: message.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)} : {}),
    },
    body,
  });
  if (response.status === 404 || response.status === 410) {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(subscription.endpoint).run();
    return false;
  }
  return response.ok;
}

/** Sends to every device of a user. Returns how many accepted it. */
export async function pushToUser(env: Bindings, userId: string, message: PushMessage): Promise<number> {
  const {results} = await env.DB.prepare('SELECT endpoint, user_id, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
    .bind(userId).all<PushSubscriptionRow>();
  const sent = await Promise.all(results.map(row => sendPush(env, row, message).catch(() => false)));
  return sent.filter(Boolean).length;
}
