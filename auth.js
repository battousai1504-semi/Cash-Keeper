import {esc} from './data.js';

const storageKeys = {profile:'sotieu-account-profile',guest:'sotieu-guest-mode'};
const appleScript = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
const url = new URL(location.href);
const accountPage = url.searchParams.has('account');
let appleSDK;

const storage = {
  get(key) {try {return localStorage.getItem(key);} catch {return null;}},
  set(key,value) {try {localStorage.setItem(key,value);} catch {}},
  remove(key) {try {localStorage.removeItem(key);} catch {}}
};
function savedProfile() {
  try {
    const profile = JSON.parse(storage.get(storageKeys.profile));
    if (profile && /^[a-f0-9-]{36}$/i.test(profile.id) && typeof profile.email === 'string' && typeof profile.name === 'string') return profile;
  } catch {}
  return null;
}
function clearProfile() {
  storage.remove(storageKeys.profile);
}
function rememberProfile(profile) {
  storage.set(storageKeys.profile,JSON.stringify(profile));
  storage.remove(storageKeys.guest);
}
function ledgerUrl() {
  const next = new URL(url);
  next.searchParams.delete('account');
  return next.href;
}
export function openAccount() {
  const next = new URL(location.href);
  next.searchParams.set('account','1');
  location.assign(next.href);
}
async function request(path, body) {
  let response;
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),7000);
  try {
    response = await fetch('./api/auth/'+path,{
      method:body === undefined ? 'GET' : 'POST',
      headers:body === undefined ? {} : {'Content-Type':'application/json'},
      body:body === undefined ? undefined : JSON.stringify(body),
      credentials:'same-origin',cache:'no-store',signal:controller.signal
    });
  } catch {
    throw Object.assign(new Error('Cần kết nối mạng để dùng tài khoản.'),{offline:true});
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json().catch(()=>null);
  if (!response.ok || !data) throw new Error(data?.error || 'Không thể kết nối dịch vụ tài khoản.');
  return data;
}
function loadApple() {
  if (!appleSDK) appleSDK = new Promise((resolve,reject)=>{
    const script = Object.assign(document.createElement('script'),{src:appleScript,async:true});
    script.onload = ()=>resolve(window.AppleID?.auth);
    script.onerror = ()=>{script.remove();reject(new Error('Không tải được dịch vụ Apple.'));};
    document.head.append(script);
  }).catch(error=>{appleSDK = undefined;throw error;});
  return appleSDK;
}
function guest() {
  clearProfile();
  storage.set(storageKeys.guest,'1');
  location.replace(ledgerUrl());
}
function enter(profile) {
  rememberProfile(profile);
  location.replace(ledgerUrl());
}
function frame(screen,body) {
  screen.classList.add('auth-screen');
  screen.innerHTML = `<div class="auth-card">
    <div class="auth-brand"><img src="./icons/app-192.png" width="48" height="48" alt=""><strong>Sổ Tiêu</strong></div>
    ${body}
    <p class="auth-feedback" role="status" aria-live="polite"></p>
  </div>`;
  const card = screen.querySelector('.auth-card');
  const feedback = card.querySelector('.auth-feedback');
  return {card, say(message,error = true) { feedback.textContent = message; feedback.dataset.error = String(error); }};
}
function renderProfile(screen, profile, offline) {
  const {card,say} = frame(screen,`<div class="auth-heading"><h1>Tài khoản</h1>
    <p>Đã đăng nhập với <strong>${esc(profile.name)}</strong></p></div>
    <dl class="auth-profile panel"><dt>Email</dt><dd>${esc(profile.email)}</dd></dl>
    <a href="${esc(ledgerUrl())}" class="primary-button">Về sổ thu chi</a>
    <button type="button" class="soft-button" id="auth-signout">Đăng xuất</button>`);
  if (offline) say('Đang dùng sổ ngoại tuyến trên thiết bị này.',false);
  const button = card.querySelector('#auth-signout');
  button.addEventListener('click',async()=>{
    button.disabled = true;
    say('');
    try {
      await request('signout',{});
      clearProfile();
      storage.remove(storageKeys.guest);
      location.replace(url.href);
    } catch(error) {
      say(error.message);
      button.disabled = false;
    }
  });
}
const appleMark = '<svg aria-hidden="true" width="18" height="21" viewBox="0 0 20 23" fill="currentColor"><path d="M14.9 3.9C15.7 2.9 16.3 1.6 16.1.2c-1.2.1-2.6.8-3.5 1.8-.8.9-1.5 2.3-1.3 3.6 1.4.1 2.8-.7 3.6-1.7ZM17.4 12.2c0-2.5 2-3.8 2.1-3.9-1.1-1.6-2.9-1.8-3.5-1.9-1.5-.2-2.8.8-3.6.8-.8 0-1.9-.8-3.1-.8-1.6 0-3.1 1-3.9 2.4-1.7 3-.4 7.5 1.2 9.9.8 1.2 1.7 2.4 2.9 2.4 1.2-.1 1.6-.8 3.1-.8 1.4 0 1.8.8 3.1.7 1.3 0 2.1-1.2 2.9-2.4.9-1.3 1.2-2.7 1.2-2.8-.1 0-2.4-.9-2.4-3.6Z" transform="translate(-2 0)"/></svg>';

function renderLogin(screen, appleConfigured, serviceError) {
  let mode = 'signin';
  let challenge;
  let sdk;
  let preparing = false;
  let submitted = false;
  const {card,say} = frame(screen,`<div class="auth-heading"><h1>Đăng nhập</h1><p>Vào sổ cá nhân của bạn.</p></div>
    <div class="segmented auth-tabs"><button class="current" aria-pressed="true" type="button" data-auth-mode="signin">Đăng nhập</button>
    <button aria-pressed="false" type="button" data-auth-mode="signup">Tạo tài khoản</button></div>
    <form class="stack-form" id="auth-form">
      <label class="field" id="auth-name" hidden><span>Tên hiển thị</span><input name="name" maxlength="60" autocomplete="name" disabled></label>
      <label class="field"><span>Email</span><input type="email" name="email" maxlength="254" placeholder="ban@example.com"
        autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label class="field"><span>Mật khẩu</span><input type="password" name="password" maxlength="256" autocomplete="current-password" required></label>
      <p class="muted small" id="auth-password-help" hidden>Dùng ít nhất 12 ký tự.</p>
      <button class="primary-button" type="submit">Đăng nhập</button>
    </form>
    <div class="auth-divider"><span>hoặc</span></div>
    <button type="button" class="auth-apple" id="auth-apple" ${appleConfigured ? '' : 'disabled'}>${appleMark} Đăng nhập với Apple</button>
    <p class="muted small auth-apple-help">${appleConfigured ? '' : 'Tính năng Apple cần được kích hoạt trên máy chủ.'}</p>
    <button class="text-button center" type="button" id="auth-guest">Tiếp tục với sổ trên máy</button>`);

  const form = card.querySelector('form');
  const appleButton = card.querySelector('#auth-apple');
  const submit = form.querySelector('button[type=submit]');
  const tabs = [...card.querySelectorAll('[data-auth-mode]')];
  const nameField = card.querySelector('#auth-name');
  const password = form.elements.password;
  const heading = card.querySelector('.auth-heading');
  if (serviceError) say(serviceError);
  for (const tab of tabs) tab.addEventListener('click',()=>{
    if (submitted) return;
    mode = tab.dataset.authMode;
    const signup = mode === 'signup';
    nameField.hidden = !signup;
    form.elements.name.disabled = !signup;
    form.elements.name.required = signup;
    password.autocomplete = signup ? 'new-password' : 'current-password';
    password.minLength = signup ? 12 : 1;
    const help = card.querySelector('#auth-password-help');
    help.hidden = !signup;
    if (signup) password.setAttribute('aria-describedby','auth-password-help');
    else password.removeAttribute('aria-describedby');
    heading.querySelector('h1').textContent = signup ? 'Tạo tài khoản' : 'Đăng nhập';
    heading.querySelector('p').textContent = signup ? 'Tạo sổ cá nhân của bạn.' : 'Vào sổ cá nhân của bạn.';
    submit.textContent = signup ? 'Tạo tài khoản' : 'Đăng nhập';
    for (const item of tabs) {
      const active = item === tab;
      item.setAttribute('aria-pressed',String(active));
      item.classList.toggle('current',active);
    }
    say('');
  });
  function setBusy(value) {
    submitted = value;
    submit.disabled = value;
    appleButton.disabled = value || !appleConfigured;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (submitted) return;
    const data = Object.fromEntries(new FormData(form));
    setBusy(true);
    say('');
    try {
      const {user} = await request(mode,data);
      enter(user);
    } catch(error) {
      say(error.message);
      setBusy(false);
    }
  });
  async function prepareApple() {
    if (preparing) return false;
    preparing = true;
    try {
      [sdk,challenge] = await Promise.all([loadApple(),request('apple/start',{})]);
      return Boolean(sdk && challenge);
    } finally {
      preparing = false;
    }
  }
  if (appleConfigured) prepareApple().catch(()=>{});
  appleButton.addEventListener('click',async ()=>{
    if (submitted || preparing) {
      if (preparing) say('Đang chuẩn bị đăng nhập với Apple. Hãy thử lại sau vài giây.',false);
      return;
    }
    if (!challenge || challenge.expiresAt <= Date.now()+1000) {
      try {
        if (!await prepareApple()) throw new Error('Không khởi tạo được dịch vụ Apple.');
        say('Đã sẵn sàng. Chạm lại để mở cửa sổ Apple.',false);
      } catch(error) {say(error.message);}
      return;
    }
    const current = challenge;
    challenge = undefined;
    setBusy(true);
    say('');
    try {
      sdk.init({clientId:current.clientId,redirectURI:current.redirectURI,state:current.state,nonce:current.nonce,scope:'name email',usePopup:true});
      const result = await sdk.signIn();
      const {code,state} = result.authorization;
      if (state !== current.state) throw new Error('Phiên Apple hết hiệu lực. Hãy thử lại.');
      const {user} = await request('apple/complete',{
        code,state,name:[result.user?.name?.firstName,result.user?.name?.lastName].filter(Boolean).join(' ')
      });
      enter(user);
    } catch(error) {
      say(error.error === 'popup_closed_by_user' || error.error === 'user_cancelled_authorize' ?
        'Đã hủy đăng nhập với Apple.' : error.message || 'Không đăng nhập được với Apple. Hãy thử lại.');
      setBusy(false);
      prepareApple().catch(()=>{});
    }
  });
  card.querySelector('#auth-guest').addEventListener('click',()=>{if (!submitted) guest();});
}
export async function accountGate(screen) {
  let result;
  let error;
  let offline = false;
  try {
    result = await request('session');
    if (result.user) rememberProfile(result.user);
    else clearProfile();
  } catch(caught) {
    offline = Boolean(caught.offline);
    error = caught.message;
  }
  const profile = result?.user || (offline ? savedProfile() : null);
  if (accountPage) {
    if (profile) renderProfile(screen,profile,offline);
    else renderLogin(screen,Boolean(result?.appleConfigured),error);
    return {enter:false,profile:null};
  }
  if (profile || storage.get(storageKeys.guest) || (offline && !savedProfile())) return {enter:true,profile};
  renderLogin(screen,Boolean(result?.appleConfigured),error);
  return {enter:false,profile:null};
}
addEventListener('storage',event=>{
  if (Object.values(storageKeys).includes(event.key)) location.reload();
});
