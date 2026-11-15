import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';

export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const randomSecret = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');
export function equal(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left,right);
}
export function json(data, status = 200, headers = {}) {
  return Response.json(data, {status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff', ...headers}});
}
export function cookieName(request, name) {
  return new URL(request.url).protocol === 'https:' ? '__Host-sotieu-' + name : 'sotieu-dev-' + name;
}
export function getCookie(request, name) {
  const nameValue = cookieName(request,name)+'=';
  return (request.headers.get('cookie') || '').split(';').map(item=>item.trim())
    .find(item=>item.startsWith(nameValue))?.slice(nameValue.length) || '';
}
export function makeCookie(request,name,value,seconds) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${cookieName(request,name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
}
export async function jsonBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    throw new AuthError(415,'Yêu cầu cần dùng định dạng JSON.');
  }
  // Bound both fixed-size and streamed requests before parsing.
  const reader = request.body?.getReader();
  if (!reader) throw new AuthError(400,'Yêu cầu đăng nhập không hợp lệ.');
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        throw new AuthError(413,'Yêu cầu đăng nhập quá lớn.');
      }
      text += decoder.decode(chunk.value,{stream:true});
    }
    const data = JSON.parse(text + decoder.decode());
    if (data && !Array.isArray(data) && typeof data === 'object') return data;
  } catch (error) {
    if (error instanceof AuthError) throw error;
  } finally {
    reader.releaseLock();
  }
  throw new AuthError(400,'Yêu cầu đăng nhập không hợp lệ.');
}
