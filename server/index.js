import {AuthError, getCookie,hash,json,jsonBody,makeCookie,randomSecret} from './http.js';
import {hashPassword,loginEmail,validatePassword,verifyPassword} from './password.js';
import {appleSettings,completeApple,startApple} from './apple.js';

const sessionLifetime = 30 * 24 * 60 * 60;
const windowSeconds = 15 * 60;
const nowSeconds = () => Math.floor(Date.now()/1000);
const profile = account => ({id:account.id,email:account.email,name:account.display_name});
const actions = new Set(['signup','signin','signout','apple/start','apple/complete']);

function token(request) {
  const value = getCookie(request,'session');
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? hash(value) : null;
}
async function currentAccount(db,request) {
  const secret = token(request);
  return secret ? db.prepare(`SELECT accounts.id, email, display_name FROM accounts JOIN account_sessions
    ON account_sessions.account_id = accounts.id WHERE secret_hash = ? AND expires_at > ?`).bind(secret,nowSeconds()).first() : null;
}
async function sessionResponse(db,request,account,appleConfigured) {
  const secret = randomSecret();
  const now = nowSeconds();
  const queries = [
    db.prepare('DELETE FROM account_sessions WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO account_sessions VALUES (?, ?, ?)').bind(hash(secret),account.id,now+sessionLifetime)
  ];
  const previous = token(request);
  if (previous) queries.unshift(db.prepare('DELETE FROM account_sessions WHERE secret_hash = ?').bind(previous));
  await db.batch(queries);
  return json({user:profile(account),appleConfigured},200,{'Set-Cookie':makeCookie(request,'session',secret,sessionLifetime)});
}
async function rateLimit(db,request,action,email = '') {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const now = nowSeconds();
  const limiters = [[hash(action+'|ip|'+ip),action === 'signup' ? 12 : 35]];
  if (email) limiters.push([hash(action+'|email|'+email),8]);
  const counts = await db.batch([
    db.prepare('DELETE FROM auth_limits WHERE expires_at <= ?').bind(now),
    ...limiters.map(([key])=>db.prepare(`INSERT INTO auth_limits VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET count = count+1 RETURNING count`).bind(key,now+windowSeconds))
  ]);
  if (limiters.some(([,max],index)=>counts[index+1].results[0].count > max)) {
    throw new AuthError(429,'Đã thử quá nhiều lần. Hãy thử lại sau 15 phút.');
  }
}

export async function authRequest(request,env) {
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/auth/'.length);
  const apple = appleSettings(env);
  const appleConfigured = Boolean(apple && new URL(apple.redirectURI).origin === url.origin);
  try {
    if (!env.DB) throw new AuthError(503,'Máy chủ tài khoản chưa sẵn sàng. Vẫn có thể dùng sổ trên máy.');
    // Read current session state from the primary database after changes.
    const db = env.DB.withSession?.('first-primary') || env.DB;
    if (url.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
      throw new AuthError(400,'Mở ứng dụng qua HTTPS để dùng tài khoản.');
    }
    if (action === 'session' && request.method === 'GET') {
      const account = await currentAccount(db,request);
      return json({user:account ? profile(account) : null,appleConfigured});
    }
    if (!actions.has(action)) return json({error:'Không tìm thấy.'},404);
    if (request.method !== 'POST') return json({error:'Phương thức không được hỗ trợ.'},405,{Allow:'POST'});
    if (request.headers.get('origin') !== url.origin) throw new AuthError(403,'Yêu cầu đăng nhập khác nguồn bị từ chối.');
    const body = await jsonBody(request);
    if (action === 'signout') {
      const secret = token(request);
      if (secret) await db.prepare('DELETE FROM account_sessions WHERE secret_hash = ?').bind(secret).run();
      return json({user:null,appleConfigured},200,{'Set-Cookie':makeCookie(request,'session','',0)});
    }
    if (action === 'apple/start') {
      await rateLimit(db,request,action);
      return await startApple(db,request,apple);
    }
    if (action === 'apple/complete') {
      await rateLimit(db,request,action);
      const account = await completeApple(db,request,apple,body);
      return await sessionResponse(db,request,account,appleConfigured);
    }
    const email = loginEmail(body.email);
    const password = validatePassword(body.password,action === 'signup');
    await rateLimit(db,request,action,email);
    if (action === 'signup') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 60) throw new AuthError(400,'Nhập tên hiển thị từ 1 đến 60 ký tự.');
      const account = await db.prepare(`INSERT INTO accounts (id, email, display_name, login_email, password_hash)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(login_email) DO NOTHING
        RETURNING id, email, display_name`).bind(crypto.randomUUID(),email,name,email,await hashPassword(password)).first();
      if (!account) throw new AuthError(409,'Email này đã được dùng. Hãy đăng nhập.');
      return await sessionResponse(db,request,account,appleConfigured);
    }
    const account = await db.prepare('SELECT id, email, display_name, password_hash FROM accounts WHERE login_email = ?').bind(email).first();
    if (!await verifyPassword(password,account?.password_hash)) throw new AuthError(401,'Email hoặc mật khẩu chưa đúng.');
    return await sessionResponse(db,request,account,appleConfigured);
  } catch (error) {
    if (error instanceof AuthError) return json({error:error.message},error.status,error.status === 429 ? {'Retry-After':String(windowSeconds)} : {});
    console.error('Sổ Tiêu: account request failed',action,error.name,error.code || '');
    return json({error:'Không thể kết nối dịch vụ tài khoản. Hãy thử lại.'},503);
  }
}

export default {
  async fetch(request,env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/auth/')) return authRequest(request,env);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Không tìm thấy.',{status:404});
  }
};
