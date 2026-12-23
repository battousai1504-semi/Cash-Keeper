import type {Context} from 'hono';

export interface Bindings {
  DB: D1Database;
  PHOTOS?: R2Bucket;
  ASSETS?: Fetcher;
  /** Workers AI, used to read payment photos. Without it the on-device reader is used. */
  AI?: Ai;
  /** Optional: when set, new accounts must enter this code unless they join with a family invite. */
  SIGNUP_CODE?: string;
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  book_id: string;
  recovery_hash?: string | null;
  ai_scan?: number;
}

export type AppEnv = {Bindings: Bindings; Variables: {user: UserRow}};
export type AppContext = Context<AppEnv>;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const now = () => Date.now();
export const seconds = () => Math.floor(Date.now() / 1000);

const encoder = new TextEncoder();

export function randomToken(bytes = 32): string {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return base64url(buffer);
}
export function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromBase64url(value: string): Uint8Array {
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

// Cloudflare Workers caps PBKDF2 at 100k iterations, so that is the work factor used here.
const PBKDF2_ITERATIONS = 100_000;
async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, key, 256);
  return new Uint8Array(bits);
}
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${base64url(salt)}$${base64url(hash)}`;
}
const DUMMY_HASH = `pbkdf2$${PBKDF2_ITERATIONS}$${'A'.repeat(22)}$${'A'.repeat(43)}`;
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const [scheme, iterations, salt, hash] = (stored || DUMMY_HASH).split('$');
  if (scheme !== 'pbkdf2' || !salt || !hash) return false;
  const actual = base64url(await pbkdf2(password, fromBase64url(salt), Number(iterations)));
  return safeEqual(actual, hash) && Boolean(stored);
}

export function normalizeEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Nhập địa chỉ email hợp lệ.');
  return email;
}
export function checkPassword(value: unknown, signup: boolean): string {
  if (typeof value !== 'string' || !value || value.length > 200 || (signup && [...value].length < 8)) {
    throw new HttpError(400, signup ? 'Mật khẩu cần ít nhất 8 ký tự.' : 'Nhập mật khẩu.');
  }
  return value;
}
export function checkName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 40) throw new HttpError(400, 'Nhập tên từ 1 đến 40 ký tự.');
  return name;
}

export async function readJson<T = Record<string, unknown>>(c: AppContext, limit = 1_000_000): Promise<T> {
  const length = Number(c.req.header('content-length') || 0);
  if (length > limit) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
  const textBody = await c.req.text();
  if (textBody.length > limit) throw new HttpError(413, 'Dữ liệu gửi lên quá lớn.');
  try {
    const data = JSON.parse(textBody || '{}');
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as T;
  } catch { /* fallthrough */ }
  throw new HttpError(400, 'Yêu cầu không hợp lệ.');
}

export async function rateLimit(db: D1Database, key: string, max: number, windowSeconds: number): Promise<void> {
  const current = seconds();
  const hashed = await sha256(key);
  const [, row] = await db.batch<{count: number}>([
    db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').bind(current),
    db.prepare(`INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count`).bind(hashed, current + windowSeconds),
  ]);
  if ((row.results[0]?.count ?? 0) > max) throw new HttpError(429, 'Bạn thử quá nhiều lần. Hãy đợi một lúc rồi thử lại.');
}

export function clientIp(c: AppContext): string {
  return c.req.header('cf-connecting-ip') || 'local';
}

/** 16 characters from an unambiguous alphabet, shown as XXXX-XXXX-XXXX-XXXX (about 79 bits). */
export function recoveryCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const chars: string[] = [];
  while (chars.length < 16) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte < 248 && chars.length < 16) chars.push(alphabet[byte % 31]);
    }
  }
  return chars.join('').replace(/(.{4})(?=.)/g, '$1-');
}
export function normalizeRecovery(value: unknown): string {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function inviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(byte => INVITE_ALPHABET[byte % INVITE_ALPHABET.length]).join('');
}
