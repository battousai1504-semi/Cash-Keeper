import {randomBytes, scrypt, timingSafeEqual} from 'node:crypto';
import {AuthError} from './http.js';

const VERSION = 'scrypt-v1';
const KEY_SIZE = 32;
const options = {N:32768, r:8, p:3, maxmem:40 * 1024 * 1024};
const dummyHash = `${VERSION}.${Buffer.alloc(16).toString('base64url')}.${Buffer.alloc(KEY_SIZE).toString('base64url')}`;

function derive(password,salt) {
  // OWASP's scrypt profile N=2^15, r=8, p=3 keeps the working set near 32 MiB.
  return new Promise((resolve,reject) => {
    scrypt(password,salt,KEY_SIZE,options,(error,key)=>error ? reject(error) : resolve(key));
  });
}
export function loginEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError(400,'Nhập địa chỉ email hợp lệ.');
  }
  return email;
}
export function validatePassword(value, signup = false) {
  if (typeof value !== 'string' || !value || Buffer.byteLength(value) > 256 || (signup && [...value].length < 12)) {
    throw new AuthError(400,signup ? 'Mật khẩu cần ít nhất 12 ký tự và tối đa 256 byte.' : 'Nhập mật khẩu hợp lệ.');
  }
  return value;
}
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password,salt);
  return [VERSION,salt.toString('base64url'),key.toString('base64url')].join('.');
}
export async function verifyPassword(password,stored) {
  const [version,salt,key] = (stored || dummyHash).split('.');
  if (version !== VERSION || !salt || !key) throw new Error('Unsupported password hash version');
  const expected = Buffer.from(key,'base64url');
  const actual = await derive(password,Buffer.from(salt,'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected,actual) && Boolean(stored);
}
