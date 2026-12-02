import {useState} from 'react';
import type {Profile} from '../../shared/types';
import {api} from '../lib/api';
import {LangToggle, Segmented} from '../components/ui';
import {t} from '../i18n';

export function AuthScreen({onSignedIn, notice}: {onSignedIn: (user: Profile) => void; notice?: string}) {
  const [mode, setMode] = useState<'signin' | 'signup'>(new URLSearchParams(location.search).has('invite') ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState(new URLSearchParams(location.search).get('invite') ?? '');
  const [error, setError] = useState(notice ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const body = mode === 'signup' ? {name, email, password, invite} : {email, password};
      const {user} = await api<{user: Profile}>(`/api/auth/${mode}`, {json: body});
      onSignedIn(user);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Không đăng nhập được.'));
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <LangToggle />
      <div className="auth-hero">
        <img src="/icons/app-192.png" alt="" width={76} height={76} />
        <h1>CashKeeper</h1>
        <p>{t('Chụp là ghi. Tiêu gì cũng nhớ.')}</p>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <Segmented value={mode} onChange={next => { setMode(next); setError(''); }} options={[['signin', t('Đăng nhập')], ['signup', t('Tạo tài khoản')]]} />
        {mode === 'signup' && (
          <label className="field"><span className="field-label">{t('Tên của bạn')}</span>
            <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" maxLength={40} required placeholder={t('VD: Lâm')} /></label>
        )}
        <label className="field"><span className="field-label">Email</span>
          <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required placeholder="ban@email.com" /></label>
        <label className="field"><span className="field-label">{t('Mật khẩu')}</span>
          <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            minLength={mode === 'signup' ? 8 : 1} required placeholder={mode === 'signup' ? t('Ít nhất 8 ký tự') : ''} /></label>
        {mode === 'signup' && (
          <label className="field"><span className="field-label">{t('Mã mời')}</span>
            <span className="input-with-action">
              <input value={invite} onChange={event => setInvite(event.target.value)} autoCapitalize="characters" placeholder="ABCD-EFGH" maxLength={20} />
              {!invite && 'clipboard' in navigator && 'readText' in navigator.clipboard && (
                <button type="button" className="text-btn" onClick={async () => {
                  const text = await navigator.clipboard.readText().catch(() => '');
                  const code = /[A-Z0-9]{4}-?[A-Z0-9]{4}/i.exec(text)?.[0];
                  if (code) setInvite(code.toUpperCase());
                }}>{t('Dán')}</button>
              )}
            </span>
            <span className="field-hint">{t('Mã trên QR người giới thiệu gửi bạn, hoặc mã đăng ký của máy chủ.')}</span></label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn primary block large" disabled={busy}>{busy ? t('Đang xử lý…') : mode === 'signup' ? t('Tạo tài khoản') : t('Đăng nhập')}</button>
      </form>
    </div>
  );
}
