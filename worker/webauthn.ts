// Passkeys (WebAuthn) verified with WebCrypto, without libraries: just enough CBOR to read the
// authenticator's data, COSE keys turned into JWK, and ES256 / RS256 signature checks.
import {base64url, fromBase64url, safeEqual} from './lib';

type Cbor = number | string | boolean | null | Uint8Array | Cbor[] | Map<Cbor, Cbor>;

/** Decodes one CBOR item (RFC 8949); only the types WebAuthn uses. */
export function decodeCbor(bytes: Uint8Array): Cbor {
  let offset = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return bytes[offset++];
    if (info === 25) { const value = view.getUint16(offset); offset += 2; return value; }
    if (info === 26) { const value = view.getUint32(offset); offset += 4; return value; }
    if (info === 27) { const value = Number(view.getBigUint64(offset)); offset += 8; return value; }
    throw new Error('cbor: unsupported length');
  };
  const item = (depth: number): Cbor => {
    if (depth > 16 || offset >= bytes.length) throw new Error('cbor: malformed');
    const head = bytes[offset++];
    const major = head >> 5, info = head & 31;
    switch (major) {
      case 0: return length(info);
      case 1: return -1 - length(info);
      case 2: { const size = length(info); const value = bytes.slice(offset, offset + size); offset += size; if (value.length !== size) throw new Error('cbor: short'); return value; }
      case 3: { const size = length(info); const value = new TextDecoder().decode(bytes.subarray(offset, offset + size)); offset += size; return value; }
      case 4: { const size = length(info); return Array.from({length: size}, () => item(depth + 1)); }
      case 5: { const size = length(info); const map = new Map<Cbor, Cbor>(); for (let i = 0; i < size; i++) map.set(item(depth + 1), item(depth + 1)); return map; }
      case 7: if (info === 20) return false; if (info === 21) return true; if (info === 22) return null; break;
    }
    throw new Error('cbor: unsupported type');
  };
  return item(0);
}

export interface AuthenticatorData {
  rpIdHash: Uint8Array; userPresent: boolean; userVerified: boolean; signCount: number;
  credentialId?: Uint8Array; publicKey?: Map<Cbor, Cbor>;
}

export function parseAuthenticatorData(data: Uint8Array): AuthenticatorData {
  if (data.length < 37) throw new Error('authData too short');
  const flags = data[32];
  const result: AuthenticatorData = {
    rpIdHash: data.slice(0, 32), userPresent: !!(flags & 1), userVerified: !!(flags & 4),
    signCount: new DataView(data.buffer, data.byteOffset + 33, 4).getUint32(0),
  };
  if (flags & 64) {
    // Attested credential data: AAGUID (16), credential id length (2), credential id, COSE public key.
    const idLength = new DataView(data.buffer, data.byteOffset + 53, 2).getUint16(0);
    result.credentialId = data.slice(55, 55 + idLength);
    const key = decodeCbor(data.subarray(55 + idLength));
    if (!(key instanceof Map)) throw new Error('bad public key');
    result.publicKey = key;
  }
  return result;
}

export interface StoredKey {jwk: JsonWebKey; alg: number}

/** COSE_Key → JWK for WebCrypto. ES256 (-7) and RS256 (-257) cover passkeys from Apple, Google and Microsoft. */
export function coseToJwk(key: Map<Cbor, Cbor>): StoredKey {
  const alg = key.get(3);
  const bytes = (label: number) => {
    const value = key.get(label);
    if (!(value instanceof Uint8Array)) throw new Error('bad key');
    return base64url(value);
  };
  if (key.get(1) === 2 && alg === -7 && key.get(-1) === 1) return {alg, jwk: {kty: 'EC', crv: 'P-256', x: bytes(-2), y: bytes(-3)}};
  if (key.get(1) === 3 && alg === -257) return {alg, jwk: {kty: 'RSA', n: bytes(-1), e: bytes(-2), alg: 'RS256'}};
  throw new Error('unsupported key');
}

/** ECDSA signatures arrive DER-encoded; WebCrypto wants r and s as 32 bytes each. */
export function derToRaw(der: Uint8Array): Uint8Array {
  if (der[0] !== 0x30) throw new Error('bad signature');
  let offset = der[1] & 0x80 ? 2 + (der[1] & 0x7f) : 2;
  const out = new Uint8Array(64);
  for (const start of [0, 32]) {
    if (der[offset] !== 0x02) throw new Error('bad signature');
    const size = der[offset + 1];
    let value = der.subarray(offset + 2, offset + 2 + size);
    while (value.length > 32 && value[0] === 0) value = value.subarray(1);
    if (value.length > 32) throw new Error('bad signature');
    out.set(value, start + 32 - value.length);
    offset += 2 + size;
  }
  return out;
}

const sha256Bytes = async (data: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', data));

export interface Expected {challenge: string; origin: string; rpId: string}

async function checkClientData(clientDataJSON: Uint8Array, type: string, expected: Expected) {
  let data: {type?: string; challenge?: string; origin?: string; crossOrigin?: boolean};
  try { data = JSON.parse(new TextDecoder().decode(clientDataJSON)); } catch { throw new Error('bad clientData'); }
  if (data.type !== type) throw new Error('wrong type');
  if (typeof data.challenge !== 'string' || !safeEqual(data.challenge, expected.challenge)) throw new Error('wrong challenge');
  if (data.origin !== expected.origin || data.crossOrigin) throw new Error('wrong origin');
}

async function checkAuthData(auth: AuthenticatorData, expected: Expected) {
  const rpHash = base64url(await sha256Bytes(new TextEncoder().encode(expected.rpId)));
  if (!safeEqual(base64url(auth.rpIdHash), rpHash)) throw new Error('wrong rpId');
  if (!auth.userPresent || !auth.userVerified) throw new Error('user not verified');
}

/** Reads the challenge out of clientDataJSON so the server can look up which ceremony it belongs to. */
export function challengeOf(clientDataJSON: string): string {
  try {
    const value = JSON.parse(new TextDecoder().decode(fromBase64url(clientDataJSON))).challenge;
    return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value) ? value : '';
  } catch {
    return '';
  }
}

export interface Registration {clientDataJSON: string; attestationObject: string}

/** Checks a new passkey (attestation "none": the key is trusted on first use, as browsers recommend for this kind of app). */
export async function verifyRegistration(response: Registration, expected: Expected) {
  await checkClientData(fromBase64url(response.clientDataJSON), 'webauthn.create', expected);
  const attestation = decodeCbor(fromBase64url(response.attestationObject));
  const authData = attestation instanceof Map ? attestation.get('authData') : null;
  if (!(authData instanceof Uint8Array)) throw new Error('bad attestation');
  const auth = parseAuthenticatorData(authData);
  await checkAuthData(auth, expected);
  if (!auth.credentialId || !auth.publicKey || !auth.credentialId.length || auth.credentialId.length > 1023) throw new Error('no credential');
  return {credentialId: base64url(auth.credentialId), key: coseToJwk(auth.publicKey), signCount: auth.signCount};
}

export interface Assertion {clientDataJSON: string; authenticatorData: string; signature: string}

/** Checks a sign-in. Returns the authenticator's new signature counter. */
export async function verifyAssertion(response: Assertion, stored: StoredKey, signCount: number, expected: Expected): Promise<number> {
  const clientData = fromBase64url(response.clientDataJSON);
  await checkClientData(clientData, 'webauthn.get', expected);
  const authData = fromBase64url(response.authenticatorData);
  const auth = parseAuthenticatorData(authData);
  await checkAuthData(auth, expected);
  const signed = new Uint8Array(authData.length + 32);
  signed.set(authData);
  signed.set(await sha256Bytes(clientData), authData.length);
  const signature = fromBase64url(response.signature);
  const ok = stored.alg === -7
    ? await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'},
      await crypto.subtle.importKey('jwk', stored.jwk, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']), derToRaw(signature), signed)
    : await crypto.subtle.verify({name: 'RSASSA-PKCS1-v1_5'},
      await crypto.subtle.importKey('jwk', stored.jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']), signature, signed);
  if (!ok) throw new Error('bad signature');
  // Passkeys synced through iCloud or Google always report 0. A counter that goes backwards means a cloned key.
  if ((auth.signCount || signCount) && auth.signCount <= signCount) throw new Error('counter went backwards');
  return auth.signCount;
}
