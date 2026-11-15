import {AuthError,equal, getCookie,hash,makeCookie,randomSecret,json} from './http.js';

const issuer = 'https://appleid.apple.com';
const lifetime = 10 * 60;
let cachedKeys;
const invalidToken = () => new AuthError(401,'Apple không xác nhận được phiên đăng nhập. Hãy thử lại.');
const unavailable = () => new AuthError(503,'Chưa cấu hình đăng nhập với Apple trên máy chủ.');

export function appleSettings(env) {
  const {APPLE_CLIENT_ID:clientId,APPLE_TEAM_ID:team,APPLE_KEY_ID:keyId,APPLE_PRIVATE_KEY:privateKey,APPLE_REDIRECT_URI:redirectURI} = env;
  if (![clientId,team,keyId,privateKey,redirectURI].every(value=>typeof value === 'string' && value.trim())) return null;
  try {
    const redirect = new URL(redirectURI);
    if (redirect.protocol !== 'https:' || redirect.hash || redirect.username || redirect.password) return null;
  } catch {
    return null;
  }
  return {clientId,team,keyId,privateKey,redirectURI};
}
export async function startApple(db,request,settings) {
  if (!settings) throw unavailable();
  if (new URL(settings.redirectURI).origin !== new URL(request.url).origin) {
    throw new AuthError(503,'Tên miền này chưa được cấu hình cho Đăng nhập với Apple.');
  }
  const now = Math.floor(Date.now()/1000);
  const secret = randomSecret(), state = randomSecret(), nonce = randomSecret();
  await db.batch([
    db.prepare('DELETE FROM apple_challenges WHERE expires_at <= ?').bind(now),
    db.prepare('INSERT INTO apple_challenges VALUES (?, ?, ?, ?)').bind(hash(secret),state,nonce,now+lifetime)
  ]);
  return json({clientId:settings.clientId,redirectURI:settings.redirectURI,state,nonce,expiresAt:(now+lifetime)*1000},
    200,{'Set-Cookie':makeCookie(request,'apple',secret,lifetime)});
}
async function getChallenge(db,request,state) {
  const secret = getCookie(request,'apple');
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret) || !/^[A-Za-z0-9_-]{43}$/.test(state || '')) throw invalidToken();
  const challenge = await db.prepare(`DELETE FROM apple_challenges WHERE secret_hash = ? AND state = ?
    AND expires_at > ? RETURNING state, nonce`).bind(hash(secret),state,Math.floor(Date.now()/1000)).first();
  if (!challenge || !equal(challenge.state,state)) throw invalidToken();
  return challenge;
}
async function clientSecret(settings) {
  const pem = settings.privateKey.replaceAll('\\n','\n')
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
  const key = await crypto.subtle.importKey('pkcs8',Buffer.from(pem,'base64'),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now()/1000);
  const input = encode({alg:'ES256',kid:settings.keyId})+'.'+encode({
    iss:settings.team,sub:settings.clientId,aud:issuer,iat:now,exp:now+300
  });
  const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,Buffer.from(input));
  return input+'.'+Buffer.from(signature).toString('base64url');
}
async function keyFor(kid, fetcher) {
  if (cachedKeys?.fetcher === fetcher && cachedKeys.expires > Date.now()) {
    const key = cachedKeys.keys.find(item=>item.kid === kid);
    if (key) return key;
  }
  const response = await fetcher(issuer+'/auth/keys',{signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw invalidToken();
  const {keys} = await response.json();
  if (!Array.isArray(keys)) throw invalidToken();
  cachedKeys = {keys,fetcher,expires:Date.now() + 60*60*1000};
  return keys.find(item=>item.kid === kid);
}
async function verifyToken(token, settings, nonce, fetcher) {
  if (typeof token !== 'string' || token.length > 8192) throw invalidToken();
  const [header,payload,signature,extra] = token.split('.');
  if (!header || !payload || !signature || extra !== undefined) throw invalidToken();
  let claims, algorithm;
  try {
    claims = JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
    algorithm = JSON.parse(Buffer.from(header,'base64url').toString('utf8'));
  } catch { throw invalidToken(); }
  if (algorithm?.alg !== 'RS256' || typeof algorithm.kid !== 'string') throw invalidToken();
  const jwk = await keyFor(algorithm.kid,fetcher);
  if (!jwk || jwk.kty !== 'RSA' || jwk.alg !== 'RS256') throw invalidToken();
  const verifyKey = await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',verifyKey,Buffer.from(signature,'base64url'),Buffer.from(header+'.'+payload))) {
    throw invalidToken();
  }
  const now = Math.floor(Date.now()/1000);
  if (claims?.iss !== issuer || claims.aud !== settings.clientId || !Number.isSafeInteger(claims.exp) ||
      claims.exp <= now || !Number.isSafeInteger(claims.iat) || claims.iat > now+60 ||
      !equal(claims.nonce,nonce) || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) {
    throw invalidToken();
  }
  return claims;
}

export async function completeApple(db,request,settings,body,fetcher = fetch) {
  if (!settings) throw unavailable();
  if (new URL(settings.redirectURI).origin !== new URL(request.url).origin) throw unavailable();
  if (typeof body.state !== 'string' || typeof body.code !== 'string' || !body.code || body.code.length > 2048) throw invalidToken();
  const challenge = await getChallenge(db,request,body.state);
  const response = await fetcher(issuer+'/auth/token',{
    method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({
      client_id:settings.clientId,client_secret:await clientSecret(settings),
      code:body.code,grant_type:'authorization_code',redirect_uri:settings.redirectURI
    }),signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw invalidToken();
  const {id_token} = await response.json();
  const claims = await verifyToken(id_token,settings,challenge.nonce,fetcher);
  const existing = await db.prepare('SELECT id, email, display_name FROM accounts WHERE apple_subject = ?').bind(claims.sub).first();
  if (existing) return existing;
  if ((claims.email_verified !== true && claims.email_verified !== 'true') ||
      typeof claims.email !== 'string' || !claims.email || claims.email.length > 254) throw invalidToken();
  const name = typeof body.name === 'string' ? body.name.trim().slice(0,60) : '';
  // Apple identities are keyed by the verified subject. Never merge by an email address.
  return db.prepare(`INSERT INTO accounts (id, email, display_name, apple_subject) VALUES (?, ?, ?, ?)
    ON CONFLICT(apple_subject) DO UPDATE SET apple_subject = excluded.apple_subject
    RETURNING id, email, display_name`).bind(crypto.randomUUID(),claims.email,name || claims.email,claims.sub).first();
}
