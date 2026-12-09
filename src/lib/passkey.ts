import type {Profile} from '../../shared/types';
import {api} from './api';
import {t} from '../i18n';

export interface PasskeyInfo {id: string; name: string; createdAt: number; lastUsedAt: number | null}

export const passkeySupported = () => typeof window !== 'undefined' && 'PublicKeyCredential' in window && !!navigator.credentials;

const toBytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const toText = (buffer: ArrayBuffer | null) => {
  if (!buffer) return null;
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** A name for this device, shown in the passkey list. */
export function deviceName(ua = navigator.userAgent): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  return t('Máy này');
}

/** Turns browser errors into something a person can act on, or null when they simply cancelled. */
function explain(error: unknown): Error | null {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') return null;
    if (error.name === 'InvalidStateError') return new Error(t('Máy này đã có passkey cho tài khoản của bạn.'));
    return new Error(t('Máy này chưa dùng được passkey.'));
  }
  return error instanceof Error ? error : new Error(t('Có lỗi xảy ra.'));
}

/** Creates a passkey on this device. Returns the updated list, or null if the person cancelled. */
export async function addPasskey(): Promise<PasskeyInfo[] | null> {
  const options = await api<{
    challenge: string; rp: PublicKeyCredentialRpEntity; user: {id: string; name: string; displayName: string};
    pubKeyCredParams: PublicKeyCredentialParameters[]; timeout: number; attestation: AttestationConveyancePreference;
    authenticatorSelection: AuthenticatorSelectionCriteria; excludeCredentials: {type: 'public-key'; id: string}[];
  }>('/api/passkeys/options', {json: {}});
  let credential: PublicKeyCredential;
  try {
    credential = await navigator.credentials.create({publicKey: {
      ...options,
      challenge: toBytes(options.challenge),
      user: {...options.user, id: toBytes(options.user.id)},
      excludeCredentials: options.excludeCredentials.map(item => ({type: item.type, id: toBytes(item.id)})),
    }}) as PublicKeyCredential;
  } catch (error) {
    const reason = explain(error);
    if (reason) throw reason;
    return null;
  }
  const response = credential.response as AuthenticatorAttestationResponse;
  const result = await api<{passkeys: PasskeyInfo[]}>('/api/passkeys', {json: {
    name: deviceName(),
    credential: {id: credential.id, type: credential.type, response: {clientDataJSON: toText(response.clientDataJSON), attestationObject: toText(response.attestationObject)}},
  }});
  return result.passkeys;
}

/** Signs in with a passkey saved on this device or in iCloud Keychain. Null if the person cancelled. */
export async function signInWithPasskey(): Promise<Profile | null> {
  const options = await api<{challenge: string; rpId: string; timeout: number; userVerification: UserVerificationRequirement}>('/api/auth/passkey/options', {json: {}});
  let credential: PublicKeyCredential;
  try {
    credential = await navigator.credentials.get({publicKey: {...options, challenge: toBytes(options.challenge), allowCredentials: []}}) as PublicKeyCredential;
  } catch (error) {
    const reason = explain(error);
    if (reason) throw reason;
    return null;
  }
  const response = credential.response as AuthenticatorAssertionResponse;
  const result = await api<{user: Profile}>('/api/auth/passkey', {json: {credential: {id: credential.id, type: credential.type, response: {
    clientDataJSON: toText(response.clientDataJSON), authenticatorData: toText(response.authenticatorData),
    signature: toText(response.signature), userHandle: toText(response.userHandle),
  }}}});
  return result.user;
}
