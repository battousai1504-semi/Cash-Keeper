import {Hono} from 'hono';
import {getCookie, setCookie, deleteCookie} from 'hono/cookie';
import type {Entry, Inbox, Profile} from '../shared/types';
import {parseReceipt, type RecentItem} from '../shared/receipt';
import {validRecord, ID_PATTERN} from '../shared/validate';
import {dateKey, isDateKey} from '../shared/dates';
import {
  type AppContext, type AppEnv, type UserRow, HttpError, base64url, checkName, checkPassword, clientIp, hashPassword, inviteCode,
  normalizeEmail, normalizeRecovery, now, randomToken, rateLimit, readJson, recoveryCode, safeEqual, seconds, sha256, verifyPassword,
} from './lib';
import {applyMutations, checkMutations, createBookStatements, pull} from './data';
import {MAX_PHOTO_BYTES, deletePhoto, loadPhoto, photoVariant, storePhoto} from './photos';
import {readPhoto} from './extract';
import {isPushEndpoint, pushToUser, vapidKeys} from './push';
import {localTime, runReminders} from './reminders';
import {NUDGES_PER_DAY, nudgeDecision, nudgeMessage, nudgeSilent} from './nudge';
import {challengeOf, verifyAssertion, verifyRegistration} from './webauthn';

const SESSION_DAYS = 400;
const QUICK_LINK_DAYS = 7;
const app = new Hono<AppEnv>().basePath('/api');

const cookieName = (c: AppContext) => new URL(c.req.url).protocol === 'https:' ? '__Host-sid' : 'sid';
const profile = (user: UserRow): Profile => ({
  id: user.id, name: user.name, email: user.email, avatar: user.avatar, bookId: user.book_id, hasRecovery: !!user.recovery_hash,
  aiScan: user.ai_scan !== 0,
});

app.onError((error, c) => {
  if (error instanceof HttpError) return c.json({error: error.message}, error.status as 400);
  console.error('api error', c.req.method, c.req.path, error);
  return c.json({error: 'Máy chủ đang gặp sự cố. Hãy thử lại.'}, 500);
});
app.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', c.res.headers.get('Cache-Control') || 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

async function startSession(c: AppContext, userId: string) {
  const token = randomToken();
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, seconds() + SESSION_DAYS * 86400).run();
  setCookie(c, cookieName(c), token, {
    path: '/', httpOnly: true, sameSite: 'Lax', secure: cookieName(c).startsWith('__Host-'), maxAge: SESSION_DAYS * 86400,
  });
}

async function currentUser(c: AppContext): Promise<UserRow | null> {
  const token = getCookie(c, cookieName(c));
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return c.env.DB.prepare(`SELECT users.id, email, name, avatar, book_id, recovery_hash, ai_scan FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires_at > ?`).bind(await sha256(token), seconds()).first<UserRow>();
}

// Cookie-authenticated writes must come from this origin.
function sameOrigin(c: AppContext) {
  if (['GET', 'HEAD'].includes(c.req.method)) return;
  if (c.req.header('origin') !== new URL(c.req.url).origin) throw new HttpError(403, 'Yêu cầu bị từ chối.');
}

const auth = async (c: AppContext, next: () => Promise<void>) => {
  sameOrigin(c);
  const user = await currentUser(c);
  if (!user) throw new HttpError(401, 'Phiên đăng nhập đã hết. Hãy đăng nhập lại.');
  c.set('user', user);
  await next();
};

// ---------- Accounts ----------
app.post('/auth/signup', async c => {
  sameOrigin(c);
  const body = await readJson(c);
  const name = checkName(body.name);
  const email = normalizeEmail(body.email);
  const password = checkPassword(body.password, true);
  const invite = typeof body.invite === 'string' ? body.invite.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  await rateLimit(c.env.DB, `signup|${clientIp(c)}`, 10, 3600);
  // When the server sets SIGNUP_CODE, new accounts need it or a valid invite from an existing user's QR code.
  const signupCode = (c.env.SIGNUP_CODE || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (signupCode && !(invite && safeEqual(invite, signupCode))) {
    if (!invite) throw new HttpError(403, 'Cần mã mời để tạo tài khoản. Hãy quét mã QR từ người giới thiệu.');
    const referrer = await c.env.DB.prepare('SELECT id FROM books WHERE invite_code = ? AND invite_expires_at > ?')
      .bind(invite, now()).first<{id: string}>();
    if (!referrer) throw new HttpError(400, 'Mã mời không đúng hoặc đã hết hạn.');
  }
  if (await c.env.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) {
    throw new HttpError(409, 'Email này đã có tài khoản. Hãy đăng nhập.');
  }
  const userId = crypto.randomUUID();
  const bookId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [...createBookStatements(c.env.DB, bookId, userId, name)];
  const recovery = recoveryCode();
  statements.push(c.env.DB.prepare('INSERT INTO users (id, email, name, password_hash, book_id, created_at, recovery_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(userId, email, name, await hashPassword(password), bookId, now(), await sha256(normalizeRecovery(recovery))));
  await c.env.DB.batch(statements);
  await startSession(c, userId);
  return c.json({user: {id: userId, name, email, avatar: null, bookId, hasRecovery: true} satisfies Profile, recoveryCode: recovery});
});

app.post('/auth/signin', async c => {
  sameOrigin(c);
  const body = await readJson(c);
  const email = normalizeEmail(body.email);
  const password = checkPassword(body.password, false);
  await rateLimit(c.env.DB, `signin|${clientIp(c)}`, 30, 900);
  await rateLimit(c.env.DB, `signin|${email}`, 10, 900);
  const user = await c.env.DB.prepare('SELECT id, email, name, avatar, book_id, recovery_hash, ai_scan, password_hash FROM users WHERE email = ?')
    .bind(email).first<UserRow & {password_hash: string}>();
  if (!await verifyPassword(password, user?.password_hash) || !user) throw new HttpError(401, 'Email hoặc mật khẩu chưa đúng.');
  await startSession(c, user.id);
  return c.json({user: profile(user)});
});

/** Forgot password: the email plus the recovery code set a new password and issue a fresh code. */
app.post('/auth/recover', async c => {
  sameOrigin(c);
  const body = await readJson(c);
  const email = normalizeEmail(body.email);
  const code = normalizeRecovery(body.code);
  const password = checkPassword(body.password, true);
  await rateLimit(c.env.DB, `recover|${clientIp(c)}`, 20, 3600);
  await rateLimit(c.env.DB, `recover|${email}`, 5, 3600);
  const user = await c.env.DB.prepare('SELECT id, email, name, avatar, book_id, recovery_hash, ai_scan FROM users WHERE email = ?').bind(email).first<UserRow>();
  const given = await sha256(code || 'none');
  if (!user?.recovery_hash || code.length !== 16 || !safeEqual(user.recovery_hash, given)) {
    throw new HttpError(400, 'Email hoặc mã khôi phục chưa đúng.');
  }
  const fresh = recoveryCode();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?')
      .bind(await hashPassword(password), await sha256(normalizeRecovery(fresh)), user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  await startSession(c, user.id);
  return c.json({user: profile({...user, recovery_hash: 'set'}), recoveryCode: fresh});
});

app.post('/auth/signout', async c => {
  sameOrigin(c);
  const token = getCookie(c, cookieName(c));
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  deleteCookie(c, cookieName(c), {path: '/', secure: cookieName(c).startsWith('__Host-')});
  return c.json({ok: true});
});

// ---------- Passkeys ----------
const CHALLENGE_SECONDS = 300;
const MAX_PASSKEYS = 10;
/** Passkeys belong to the host the app is served from, so the local dev server and production keep separate ones. */
const relyingParty = (c: AppContext) => {
  const url = new URL(c.req.url);
  return {rpId: url.hostname, origin: url.origin};
};

async function newChallenge(c: AppContext, userId: string | null): Promise<string> {
  const challenge = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?').bind(seconds()),
    c.env.DB.prepare('INSERT INTO webauthn_challenges (challenge, user_id, expires_at) VALUES (?, ?, ?)').bind(challenge, userId, seconds() + CHALLENGE_SECONDS),
  ]);
  return challenge;
}

/** Uses up the challenge signed by the browser. It must belong to this ceremony: the signed-in user when adding, nobody when signing in. */
async function takeChallenge(c: AppContext, clientDataJSON: unknown, userId: string | null): Promise<string> {
  const challenge = typeof clientDataJSON === 'string' ? challengeOf(clientDataJSON) : '';
  const row = challenge ? await c.env.DB.prepare('DELETE FROM webauthn_challenges WHERE challenge = ? AND expires_at > ? RETURNING user_id')
    .bind(challenge, seconds()).first<{user_id: string | null}>() : null;
  if (!row || row.user_id !== userId) throw new HttpError(400, 'Phiên xác thực đã hết hạn. Hãy thử lại.');
  return challenge;
}

async function passkeyList(c: AppContext, userId: string) {
  const {results} = await c.env.DB.prepare('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at')
    .bind(userId).all<{id: string; name: string; created_at: number; last_used_at: number | null}>();
  return results.map(row => ({id: row.id, name: row.name, createdAt: row.created_at, lastUsedAt: row.last_used_at}));
}

type CredentialBody = {credential?: {id?: unknown; response?: Record<string, unknown>}; name?: unknown};
const field = (response: Record<string, unknown>, key: string) => typeof response[key] === 'string' ? response[key] as string : '';

app.get('/passkeys', auth, async c => c.json({passkeys: await passkeyList(c, c.get('user').id)}));

/** Options for navigator.credentials.create() on this device. */
app.post('/passkeys/options', auth, async c => {
  const user = c.get('user');
  await rateLimit(c.env.DB, `passkey-new|${user.id}`, 20, 3600);
  const existing = await passkeyList(c, user.id);
  if (existing.length >= MAX_PASSKEYS) throw new HttpError(400, 'Bạn đã có tối đa 10 passkey. Hãy xóa bớt passkey cũ.');
  return c.json({
    challenge: await newChallenge(c, user.id),
    rp: {id: relyingParty(c).rpId, name: 'CashKeeper'},
    user: {id: base64url(new TextEncoder().encode(user.id)), name: user.email, displayName: user.name},
    pubKeyCredParams: [{type: 'public-key', alg: -7}, {type: 'public-key', alg: -257}],
    timeout: CHALLENGE_SECONDS * 1000,
    attestation: 'none',
    authenticatorSelection: {residentKey: 'required', requireResidentKey: true, userVerification: 'required'},
    excludeCredentials: existing.map(item => ({type: 'public-key', id: item.id})),
  });
});

app.post('/passkeys', auth, async c => {
  const user = c.get('user');
  const body = await readJson<CredentialBody>(c, 100_000);
  const response = body.credential?.response ?? {};
  const challenge = await takeChallenge(c, response.clientDataJSON, user.id);
  let created: Awaited<ReturnType<typeof verifyRegistration>>;
  try {
    created = await verifyRegistration({clientDataJSON: field(response, 'clientDataJSON'), attestationObject: field(response, 'attestationObject')}, {challenge, ...relyingParty(c)});
  } catch {
    throw new HttpError(400, 'Không tạo được passkey. Hãy thử lại.');
  }
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : 'Passkey';
  const result = await c.env.DB.prepare('INSERT OR IGNORE INTO passkeys (id, user_id, public_key, alg, sign_count, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(created.credentialId, user.id, JSON.stringify(created.key.jwk), created.key.alg, created.signCount, name, now()).run();
  if (!result.meta.changes) throw new HttpError(409, 'Passkey này đã được thêm rồi.');
  return c.json({passkeys: await passkeyList(c, user.id)});
});

app.delete('/passkeys/:id', auth, async c => {
  const user = c.get('user');
  await c.env.DB.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).run();
  return c.json({passkeys: await passkeyList(c, user.id)});
});

/** Options for navigator.credentials.get(). No email is asked: the passkey itself says whose it is. */
app.post('/auth/passkey/options', async c => {
  sameOrigin(c);
  await rateLimit(c.env.DB, `passkey|${clientIp(c)}`, 60, 900);
  return c.json({challenge: await newChallenge(c, null), rpId: relyingParty(c).rpId, timeout: CHALLENGE_SECONDS * 1000, userVerification: 'required'});
});

app.post('/auth/passkey', async c => {
  sameOrigin(c);
  await rateLimit(c.env.DB, `passkey-in|${clientIp(c)}`, 30, 900);
  const body = await readJson<CredentialBody>(c, 100_000);
  const id = body.credential?.id;
  const response = body.credential?.response ?? {};
  const challenge = await takeChallenge(c, response.clientDataJSON, null);
  const row = typeof id === 'string' && id.length <= 1400 ? await c.env.DB.prepare(`SELECT passkeys.public_key, passkeys.alg, passkeys.sign_count,
      users.id, users.email, users.name, users.avatar, users.book_id, users.recovery_hash, users.ai_scan FROM passkeys JOIN users ON users.id = passkeys.user_id WHERE passkeys.id = ?`)
    .bind(id).first<UserRow & {public_key: string; alg: number; sign_count: number}>() : null;
  if (!row) throw new HttpError(401, 'Passkey này không còn trong tài khoản nào. Hãy đăng nhập bằng mật khẩu.');
  let signCount: number;
  try {
    signCount = await verifyAssertion(
      {clientDataJSON: field(response, 'clientDataJSON'), authenticatorData: field(response, 'authenticatorData'), signature: field(response, 'signature')},
      {jwk: JSON.parse(row.public_key) as JsonWebKey, alg: row.alg}, row.sign_count, {challenge, ...relyingParty(c)});
  } catch {
    throw new HttpError(401, 'Không xác minh được passkey. Hãy thử lại.');
  }
  await c.env.DB.prepare('UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?').bind(signCount, now(), id).run();
  await startSession(c, row.id);
  return c.json({user: profile(row)});
});

app.get('/me', async c => {
  const user = await currentUser(c);
  return c.json({user: user ? profile(user) : null});
});

app.patch('/me', auth, async c => {
  const user = c.get('user');
  const body = await readJson(c, 200_000);
  const name = body.name === undefined ? user.name : checkName(body.name);
  let avatar = user.avatar;
  if (body.avatar === null) avatar = null;
  else if (body.avatar !== undefined) {
    if (typeof body.avatar !== 'string' || body.avatar.length > 120_000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.avatar)) {
      throw new HttpError(400, 'Ảnh đại diện không hợp lệ.');
    }
    avatar = body.avatar;
  }
  const aiScan = typeof body.aiScan === 'boolean' ? Number(body.aiScan) : user.ai_scan ?? 1;
  await c.env.DB.prepare('UPDATE users SET name = ?, avatar = ?, ai_scan = ? WHERE id = ?').bind(name, avatar, aiScan, user.id).run();
  return c.json({user: profile({...user, name, avatar, ai_scan: aiScan})});
});

/** Creates a new recovery code (the old one stops working). Needs the current password. */
app.post('/me/recovery', auth, async c => {
  const user = c.get('user');
  const body = await readJson(c);
  await rateLimit(c.env.DB, `recovery|${user.id}`, 10, 900);
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{password_hash: string}>();
  if (!await verifyPassword(checkPassword(body.password, false), row?.password_hash)) throw new HttpError(400, 'Mật khẩu hiện tại chưa đúng.');
  const code = recoveryCode();
  await c.env.DB.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').bind(await sha256(normalizeRecovery(code)), user.id).run();
  return c.json({recoveryCode: code, user: profile({...user, recovery_hash: 'set'})});
});

app.post('/me/password', auth, async c => {
  const user = c.get('user');
  const body = await readJson(c);
  const row = await c.env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<{password_hash: string}>();
  await rateLimit(c.env.DB, `password|${user.id}`, 10, 900);
  if (!await verifyPassword(checkPassword(body.current, false), row?.password_hash)) throw new HttpError(400, 'Mật khẩu hiện tại chưa đúng.');
  const next = checkPassword(body.next, true);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(next), user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  await startSession(c, user.id);
  return c.json({ok: true});
});

// ---------- Sync ----------
app.get('/sync', auth, async c => {
  const since = Number(c.req.query('since') || 0);
  return c.json(await pull(c.env.DB, c.get('user').book_id, Number.isSafeInteger(since) ? since : 0));
});

app.post('/sync', auth, async c => {
  const user = c.get('user');
  const body = await readJson<{mutations?: unknown}>(c, 4_000_000);
  const mutations = checkMutations(body.mutations);
  const version = await applyMutations(c.env.DB, user.book_id, user.id, mutations);
  return c.json({version});
});

// ---------- Photos ----------
/** Reads a photo picked in the app, before it is saved. Same answer as `/quick/:id/read`. */
app.post('/scan', auth, async c => c.json({reading: await readPhoto(c.env, c.get('user'), await readBytes(c))}));

async function readBytes(c: AppContext): Promise<Uint8Array> {
  if (Number(c.req.header('content-length') || 0) > MAX_PHOTO_BYTES) throw new HttpError(413, 'Ảnh lớn hơn 15 MB.');
  return new Uint8Array(await c.req.arrayBuffer());
}
function photoId(c: AppContext): string {
  const id = c.req.param('id') ?? '';
  if (!ID_PATTERN.test(id)) throw new HttpError(400, 'Mã ảnh không hợp lệ.');
  return id;
}

app.put('/photos/:id', auth, async c => {
  await storePhoto(c.env, c.get('user').book_id, photoId(c), photoVariant(c.req.query('v')), await readBytes(c), c.req.header('content-type'));
  return c.json({ok: true});
});
app.get('/photos/:id', auth, async c => {
  const response = await loadPhoto(c.env, c.get('user').book_id, photoId(c), photoVariant(c.req.query('v')));
  return response ?? c.json({error: 'Không tìm thấy ảnh.'}, 404);
});
app.delete('/photos/:id', auth, async c => {
  await deletePhoto(c.env, c.get('user').book_id, photoId(c));
  return c.json({ok: true});
});

// ---------- Referral invites ----------
// Each user can share a QR code with an invite. It lets a friend create their own, separate account
// when the server requires a signup code. Nobody joins anyone else's book.
app.get('/invite', auth, async c => {
  const row = await c.env.DB.prepare('SELECT invite_code, invite_expires_at FROM books WHERE id = ?')
    .bind(c.get('user').book_id).first<{invite_code: string | null; invite_expires_at: number | null}>();
  const active = row?.invite_code && (row.invite_expires_at ?? 0) > now();
  return c.json({invite: active ? {code: row!.invite_code, expiresAt: row!.invite_expires_at} : null});
});

app.post('/invite', auth, async c => {
  const expiresAt = now() + 30 * 86400_000;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = inviteCode();
    try {
      await c.env.DB.prepare('UPDATE books SET invite_code = ?, invite_expires_at = ? WHERE id = ?').bind(code, expiresAt, c.get('user').book_id).run();
      return c.json({invite: {code, expiresAt}});
    } catch { /* code collision, try another */ }
  }
  throw new HttpError(500, 'Không tạo được mã mời.');
});

// ---------- iOS shortcut ----------
app.get('/shortcut', auth, async c => {
  const row = await c.env.DB.prepare('SELECT created_at, last_used_at FROM shortcut_tokens WHERE user_id = ?')
    .bind(c.get('user').id).first<{created_at: number; last_used_at: number | null}>();
  return c.json({enabled: !!row, createdAt: row?.created_at ?? null, lastUsedAt: row?.last_used_at ?? null});
});

app.post('/shortcut', auth, async c => {
  const user = c.get('user');
  const token = randomToken(24);
  await c.env.DB.batch([
    // An automation that still uses the quick-scan link keeps working: its old link lives on for reminders only.
    c.env.DB.prepare(`UPDATE users SET nudge_token_hash = (SELECT token_hash FROM shortcut_tokens WHERE user_id = users.id),
      nudge_token_at = (SELECT created_at FROM shortcut_tokens WHERE user_id = users.id)
      WHERE id = ? AND nudge_token_hash IS NULL AND nudge_called_at IS NOT NULL`).bind(user.id),
    c.env.DB.prepare('DELETE FROM shortcut_tokens WHERE user_id = ?').bind(user.id),
    c.env.DB.prepare('INSERT INTO shortcut_tokens (token_hash, user_id, created_at) VALUES (?, ?, ?)').bind(await sha256(token), user.id, now()),
  ]);
  const origin = new URL(c.req.url).origin;
  return c.json({token, url: `${origin}/api/quick?t=${token}`});
});

/** A separate link for the banking-app reminder: it can only trigger a reminder, and renewing one link leaves the other working. */
app.post('/shortcut/nudge', auth, async c => {
  const token = randomToken(24);
  await c.env.DB.prepare('UPDATE users SET nudge_token_hash = ?, nudge_token_at = ? WHERE id = ?')
    .bind(await sha256(token), now(), c.get('user').id).run();
  return c.json({token, url: `${new URL(c.req.url).origin}/api/nudge?t=${token}`});
});

app.delete('/shortcut', auth, async c => {
  await c.env.DB.prepare('DELETE FROM shortcut_tokens WHERE user_id = ?').bind(c.get('user').id).run();
  return c.json({ok: true});
});

/** Called by the Shortcut: stores the screenshot, reads the text, and returns a link to classify it. */
app.post('/quick', async c => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const token = c.req.query('t') || bearer || '';
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new HttpError(401, 'Thiếu mã phím tắt. Hãy sao chép lại liên kết trong CashKeeper.');
  const user = await c.env.DB.prepare(`SELECT users.id, email, name, avatar, book_id FROM shortcut_tokens
    JOIN users ON users.id = shortcut_tokens.user_id WHERE token_hash = ?`).bind(await sha256(token)).first<UserRow>();
  if (!user) throw new HttpError(401, 'Mã phím tắt không còn hiệu lực. Hãy tạo lại trong CashKeeper.');
  await rateLimit(c.env.DB, `quick|${user.id}`, 120, 3600);

  let text = '';
  let photo: Uint8Array | null = null;
  let declared = '';
  const type = c.req.header('content-type') || '';
  if (type.startsWith('multipart/form-data') || type.startsWith('application/x-www-form-urlencoded')) {
    const form = await c.req.formData();
    for (const [key, value] of form.entries()) {
      if (typeof value === 'string') {
        if (['text', 'ocr', 'noi_dung'].includes(key)) text += (text ? '\n' : '') + value;
      } else if (!photo && value.size) {
        if (value.size > MAX_PHOTO_BYTES) throw new HttpError(413, 'Ảnh lớn hơn 15 MB.');
        photo = new Uint8Array(await value.arrayBuffer());
        declared = value.type;
      }
    }
  } else if (type.startsWith('application/json')) {
    const body = await readJson(c, 22_000_000);
    text = typeof body.text === 'string' ? body.text : '';
    if (typeof body.image === 'string' && body.image) {
      const base64 = body.image.replace(/^data:[^,]*,/, '');
      photo = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
    }
  } else if (type.startsWith('image/')) {
    photo = await readBytes(c);
    declared = type;
  } else {
    text = await c.req.text();
  }
  if (!photo && !text.trim()) throw new HttpError(400, 'Phím tắt chưa gửi ảnh hoặc chữ nào.');

  const id = crypto.randomUUID();
  let photoId: string | undefined;
  if (photo) {
    photoId = crypto.randomUUID();
    await storePhoto(c.env, user.book_id, photoId, 'full', photo, declared);
  }
  const receipt = parseReceipt(text.slice(0, 20000));
  const inbox: Inbox = {
    id, photoId, text: receipt.text, amount: receipt.amount, date: receipt.date, time: receipt.time, note: receipt.note,
    createdBy: user.id, createdAt: now(),
  };
  if (!photoId) delete inbox.photoId;
  await applyMutations(c.env.DB, user.book_id, user.id, [{kind: 'inbox', id, data: inbox}]);
  const key = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM quick_links WHERE expires_at <= ?').bind(now()),
    c.env.DB.prepare('INSERT INTO quick_links (id, key_hash, book_id, user_id, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, await sha256(key), user.book_id, user.id, now() + QUICK_LINK_DAYS * 86400_000),
    c.env.DB.prepare('UPDATE shortcut_tokens SET last_used_at = ? WHERE user_id = ?').bind(now(), user.id),
  ]);
  const link = `${new URL(c.req.url).origin}/q/${id}#${key}`;
  if (c.req.query('format') === 'json') return c.json({url: link, id, amount: receipt.amount, note: receipt.note});
  return c.text(link);
});

async function quickLink(c: AppContext) {
  const id = c.req.param('id') ?? '';
  const key = c.req.header('x-quick-key') || '';
  if (!ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(key)) throw new HttpError(404, 'Liên kết không hợp lệ.');
  const link = await c.env.DB.prepare('SELECT id, key_hash, book_id, user_id FROM quick_links WHERE id = ? AND expires_at > ?')
    .bind(id, now()).first<{id: string; key_hash: string; book_id: string; user_id: string}>();
  if (!link || !safeEqual(link.key_hash, await sha256(key))) throw new HttpError(404, 'Liên kết đã hết hạn hoặc không đúng.');
  const record = await c.env.DB.prepare("SELECT data FROM records WHERE book_id = ? AND kind = 'inbox' AND id = ?")
    .bind(link.book_id, id).first<{data: string | null}>();
  const inbox = record?.data ? JSON.parse(record.data) as Inbox : null;
  return {link, inbox};
}

app.get('/quick/:id', async c => {
  const {link, inbox} = await quickLink(c);
  if (!inbox) return c.json({done: true});
  const {results} = await c.env.DB.prepare("SELECT kind, data FROM records WHERE book_id = ? AND kind IN ('wallet', 'category') AND data IS NOT NULL")
    .bind(link.book_id).all<{kind: string; data: string}>();
  const parse = (kind: string) => results.filter(row => row.kind === kind).map(row => JSON.parse(row.data));
  const user = await c.env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(link.user_id).first<{name: string}>();
  // Transactions and screenshots from the last few days, so the page can warn about a repeat scan.
  const {results: recentRows} = await c.env.DB.prepare(`SELECT kind, data FROM records WHERE book_id = ? AND kind IN ('entry', 'inbox')
    AND id != ? AND data IS NOT NULL AND updated_at > ? ORDER BY updated_at DESC LIMIT 300`)
    .bind(link.book_id, inbox.id, now() - 3 * 86400_000).all<{kind: 'entry' | 'inbox'; data: string}>();
  const recent: RecentItem[] = recentRows.map(row => {
    const item = JSON.parse(row.data) as Partial<Entry & Inbox>;
    return {kind: row.kind, amount: item.amount, date: item.date, time: item.time, note: item.note, categoryId: item.categoryId, createdAt: Number(item.createdAt) || 0};
  });
  return c.json({inbox, wallets: parse('wallet'), categories: parse('category'), userName: user?.name ?? '', recent});
});

/** Throws the screenshot away without recording it, for example a repeat scan. */
app.delete('/quick/:id', async c => {
  const {link, inbox} = await quickLink(c);
  if (inbox) {
    await applyMutations(c.env.DB, link.book_id, link.user_id, [{kind: 'inbox', id: inbox.id, data: null}]);
    if (inbox.photoId) await deletePhoto(c.env, link.book_id, inbox.photoId);
  }
  await c.env.DB.prepare('DELETE FROM quick_links WHERE id = ?').bind(link.id).run();
  return c.json({ok: true});
});

app.get('/quick/:id/photo', async c => {
  const {link, inbox} = await quickLink(c);
  if (!inbox?.photoId) return c.json({error: 'Không có ảnh.'}, 404);
  return (await loadPhoto(c.env, link.book_id, inbox.photoId, photoVariant(c.req.query('v')))) ?? c.json({error: 'Không có ảnh.'}, 404);
});

/** Reads the screenshot with AI. `reading: null` tells the page to use the on-device reader instead. */
app.post('/quick/:id/read', async c => {
  const {link, inbox} = await quickLink(c);
  if (!inbox?.photoId) return c.json({reading: null});
  const user = await c.env.DB.prepare('SELECT id, name, ai_scan FROM users WHERE id = ?').bind(link.user_id).first<{id: string; name: string; ai_scan: number}>();
  if (!user || user.ai_scan === 0 || !c.env.AI) return c.json({reading: null});
  const photo = await loadPhoto(c.env, link.book_id, inbox.photoId, 'full');
  return c.json({reading: photo && await readPhoto(c.env, user, new Uint8Array(await photo.arrayBuffer()))});
});

app.put('/quick/:id/photo', async c => {
  const {link, inbox} = await quickLink(c);
  if (!inbox?.photoId) throw new HttpError(404, 'Không có ảnh.');
  await storePhoto(c.env, link.book_id, inbox.photoId, photoVariant(c.req.query('v')), await readBytes(c), c.req.header('content-type'));
  return c.json({ok: true});
});

app.post('/quick/:id', async c => {
  const {link, inbox} = await quickLink(c);
  if (!inbox) throw new HttpError(409, 'Giao dịch này đã được lưu.');
  const body = await readJson(c);
  const entry: Entry = {
    id: inbox.id, type: body.type === 'income' ? 'income' : 'expense', amount: Number(body.amount),
    categoryId: String(body.categoryId ?? ''), walletId: String(body.walletId ?? ''),
    date: isDateKey(body.date) ? body.date : dateKey(), time: typeof body.time === 'string' ? body.time : '',
    note: typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '', createdBy: link.user_id, createdAt: inbox.createdAt || now(),
  };
  if (inbox.photoId) entry.photoId = inbox.photoId;
  if (!validRecord('entry', entry.id, entry)) throw new HttpError(400, 'Kiểm tra lại số tiền, danh mục và ví.');
  const refs = await c.env.DB.prepare(`SELECT kind, data FROM records WHERE book_id = ? AND data IS NOT NULL
    AND ((kind = 'category' AND id = ?) OR (kind = 'wallet' AND id = ?))`).bind(link.book_id, entry.categoryId, entry.walletId)
    .all<{kind: string; data: string}>();
  const category = refs.results.find(row => row.kind === 'category');
  if (!category || JSON.parse(category.data).type !== entry.type || !refs.results.some(row => row.kind === 'wallet')) {
    throw new HttpError(400, 'Danh mục hoặc ví không còn tồn tại.');
  }
  await applyMutations(c.env.DB, link.book_id, link.user_id, [
    {kind: 'entry', id: entry.id, data: entry},
    {kind: 'inbox', id: inbox.id, data: null},
  ]);
  await c.env.DB.prepare('DELETE FROM quick_links WHERE id = ?').bind(link.id).run();
  return c.json({ok: true});
});

// ---------- Notifications ----------
const isKey = (value: unknown, bytes: number) => typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) && value.length === Math.ceil(bytes * 4 / 3);
function deviceSettings(body: Record<string, unknown>) {
  const tzOffset = Number.isInteger(body.tzOffset) && Math.abs(body.tzOffset as number) <= 840 ? body.tzOffset as number : null;
  const lang = body.lang === 'en' || body.lang === 'vi' ? body.lang : null;
  return {tzOffset, lang};
}

app.get('/push', auth, async c => {
  const user = c.get('user');
  const row = await c.env.DB.prepare(`SELECT reminder_hour, budget_alerts, nudges, nudge_called_at, nudge_token_at,
      (SELECT COUNT(*) FROM push_subscriptions WHERE user_id = users.id) AS devices
    FROM users WHERE id = ?`).bind(user.id).first<{reminder_hour: number | null; budget_alerts: number; nudges: number; nudge_called_at: number | null; nudge_token_at: number | null; devices: number}>();
  const {publicKey} = await vapidKeys(c.env);
  return c.json({publicKey, reminderHour: row?.reminder_hour ?? null, budgetAlerts: !!row?.budget_alerts, devices: row?.devices ?? 0,
    nudges: !!row?.nudges, nudgeCalledAt: row?.nudge_called_at ?? null, nudgeLinkAt: row?.nudge_token_at ?? null,
    nudgeSilent: nudgeSilent({enabled: !!row?.nudges, calledAt: row?.nudge_called_at ?? null, linkAt: row?.nudge_token_at ?? null, now: now()})});
});

app.post('/push/subscribe', auth, async c => {
  const user = c.get('user');
  const body = await readJson(c);
  const subscription = (body.subscription ?? {}) as {endpoint?: unknown; keys?: {p256dh?: unknown; auth?: unknown}};
  if (!isPushEndpoint(subscription.endpoint) || !isKey(subscription.keys?.p256dh, 65) || !isKey(subscription.keys?.auth, 16)) {
    throw new HttpError(400, 'Đăng ký thông báo không hợp lệ.');
  }
  const {tzOffset, lang} = deviceSettings(body);
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
      .bind(subscription.endpoint, user.id, subscription.keys!.p256dh, subscription.keys!.auth, now()),
    // Keep the ten newest devices.
    c.env.DB.prepare(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint NOT IN
      (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10)`).bind(user.id, user.id),
    c.env.DB.prepare('UPDATE users SET tz_offset = COALESCE(?, tz_offset), lang = COALESCE(?, lang) WHERE id = ?').bind(tzOffset, lang, user.id),
    // Notifications are signed with the app's own address as the VAPID contact.
    c.env.DB.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('origin', ?)").bind(new URL(c.req.url).origin),
  ]);
  return c.json({ok: true});
});

app.post('/push/unsubscribe', auth, async c => {
  const body = await readJson(c);
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(String(body.endpoint ?? ''), c.get('user').id).run();
  return c.json({ok: true});
});

app.patch('/push', auth, async c => {
  const user = c.get('user');
  const body = await readJson(c);
  const {tzOffset, lang} = deviceSettings(body);
  const hour = body.reminderHour;
  if (hour !== undefined && hour !== null && !(Number.isInteger(hour) && (hour as number) >= 0 && (hour as number) <= 23)) {
    throw new HttpError(400, 'Giờ nhắc không hợp lệ.');
  }
  // Changing the alert switch clears budget_checked so the next hourly run looks at the budget again.
  await c.env.DB.prepare(`UPDATE users SET reminder_hour = CASE WHEN ?1 THEN ?2 ELSE reminder_hour END,
    budget_alerts = COALESCE(?3, budget_alerts), budget_checked = CASE WHEN ?3 IS NULL THEN budget_checked END,
    tz_offset = COALESCE(?4, tz_offset), lang = COALESCE(?5, lang), nudges = COALESCE(?7, nudges) WHERE id = ?6`)
    .bind(hour !== undefined ? 1 : 0, hour ?? null, typeof body.budgetAlerts === 'boolean' ? Number(body.budgetAlerts) : null, tzOffset, lang, user.id,
      typeof body.nudges === 'boolean' ? Number(body.nudges) : null).run();
  return c.json({ok: true});
});

app.post('/push/test', auth, async c => {
  const user = c.get('user');
  await rateLimit(c.env.DB, `push-test|${user.id}`, 10, 3600);
  const body = await readJson(c);
  const en = body.lang === 'en';
  // kind "nudge" previews the reminder sent after leaving a banking app.
  const sent = await pushToUser(c.env, user.id, body.kind === 'nudge' ? nudgeMessage(en ? 'en' : 'vi') : {
    title: 'CashKeeper', body: en ? 'Notifications are working.' : 'Thông báo đã hoạt động.', url: '/', tag: 'test',
  });
  if (!sent) throw new HttpError(400, 'Chưa gửi được. Hãy bật lại thông báo trên máy này.');
  return c.json({sent});
});

/**
 * Called by the iOS Shortcuts automation "App → Is Closed" for banking and wallet apps. GET or POST both work,
 * so the shortcut needs nothing but the link. Answers with what happened, for the shortcut's own debugging.
 */
app.on(['GET', 'POST'], '/nudge', async c => {
  const bearer = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const token = c.req.query('t') || bearer || '';
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new HttpError(401, 'Thiếu mã phím tắt. Hãy sao chép lại liên kết trong CashKeeper.');
  // Automations set up before the reminder had its own link still carry the quick-scan token.
  const user = await c.env.DB.prepare(`SELECT id, book_id, lang, tz_offset, nudges, nudged_at FROM users
    WHERE nudge_token_hash = ?1 OR id = (SELECT user_id FROM shortcut_tokens WHERE token_hash = ?1)`).bind(await sha256(token))
    .first<{id: string; book_id: string; lang: string; tz_offset: number; nudges: number; nudged_at: number | null}>();
  if (!user) throw new HttpError(401, 'Liên kết phím tắt không còn hiệu lực. Hãy tạo lại trong CashKeeper.');
  // A misbehaving automation can fire many times a minute; it must not cost much.
  await rateLimit(c.env.DB, `nudge|${user.id}`, 60, 3600);
  const time = now();
  await c.env.DB.prepare('UPDATE users SET nudge_called_at = ? WHERE id = ?').bind(time, user.id).run();
  // The newest change in the book (one indexed row): an entry or a quick scan just now means nothing was forgotten.
  const latest = await c.env.DB.prepare('SELECT updated_at FROM records WHERE book_id = ? ORDER BY version DESC LIMIT 1')
    .bind(user.book_id).first<{updated_at: number}>();
  const {day, hour} = localTime(time, user.tz_offset);
  const decision = nudgeDecision({enabled: !!user.nudges, hour, now: time, lastActivity: latest?.updated_at ?? null, lastNudge: user.nudged_at});
  if (decision !== 'send') return c.json({sent: 0, skipped: decision});
  try {
    await rateLimit(c.env.DB, `nudge-day|${user.id}|${day}`, NUDGES_PER_DAY, 86400);
  } catch {
    return c.json({sent: 0, skipped: 'daily-limit'});
  }
  await c.env.DB.prepare('UPDATE users SET nudged_at = ? WHERE id = ?').bind(time, user.id).run();
  return c.json({sent: await pushToUser(c.env, user.id, nudgeMessage(user.lang))});
});

app.all('*', c => c.json({error: 'Không tìm thấy.'}, 404));

export {app};
export default {
  fetch(request: Request, env: AppEnv['Bindings'], context: ExecutionContext) {
    if (new URL(request.url).pathname.startsWith('/api/')) return app.fetch(request, env, context);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status: 404});
  },
  scheduled(controller: ScheduledController, env: AppEnv['Bindings'], context: ExecutionContext) {
    context.waitUntil(runReminders(env, controller.scheduledTime));
  },
} satisfies ExportedHandler<AppEnv['Bindings']>;
