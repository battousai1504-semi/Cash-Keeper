import {useState} from 'react';
import {ChevronLeft, ScanFace} from 'lucide-react';
import type {Profile} from '../../shared/types';
import {api} from '../lib/api';
import {LangToggle, Segmented} from '../components/ui';
import {RecoveryCode} from '../components/Recovery';
import {passkeySupported, signInWithPasskey} from '../lib/passkey';
import {t} from '../i18n';

type Mode = 'signin' | 'signup' | 'recover';

export function AuthScreen({onSignedIn, notice}: {onSignedIn: (user: Profile) => void; notice?: string}) {
  const [mode, setMode] = useState<Mode>(new URLSearchParams(location.search).has('invite') ? 'signup' : 'signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState(new URLSearchParams(location.search).get('invite') ?? '');
  const [error, setError] = useState(notice ?? '');
  const [busy, setBusy] = useState(false);
  // After signing up or resetting, the new recovery code must be seen before entering the app.
  const [issued, setIssued] = useState<{user: Profile; code: string} | null>(null);
  const [kept, setKept] = useState(false);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const body = mode === 'signup' ? {name, email, password, invite} : mode === 'recover' ? {email, code, password} : {email, password};
      const result = await api<{user: Profile; recoveryCode?: string}>(`/api/auth/${mode}`, {json: body});
      if (result.recoveryCode) {
        setIssued({user: result.user, code: result.recoveryCode});
        setBusy(false);
      } else {
        onSignedIn(result.user);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Không đăng nhập được.'));
      setBusy(false);
    }
  };

  const passkey = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const user = await signInWithPasskey();
      if (user) return onSignedIn(user);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('Không đăng nhập được.'));
    }
    setBusy(false);
  };

  if (issued) {
    return (
      <div className="auth">
        <div className="auth-hero compact">
          <h1>{mode === 'recover' ? t('Đã đặt lại mật khẩu') : t('Lưu mã khôi phục')}</h1>
          <p>{mode === 'recover' ? t('Mã cũ đã hết hiệu lực. Đây là mã khôi phục mới của bạn.') : t('Bước cuối: giữ mã này để lấy lại tài khoản nếu quên mật khẩu.')}</p>
        </div>
        <div className="auth-card">
          <RecoveryCode code={issued.code} email={issued.user.email} />
          <label className="check-row">
            <input type="checkbox" checked={kept} onChange={event => setKept(event.target.checked)} />
            <span>{t('Tôi đã lưu mã khôi phục')}</span>
          </label>
          <button type="button" className="btn primary block large" disabled={!kept} onClick={() => onSignedIn(issued.user)}>{t('Vào CashKeeper')}</button>
        </div>
      </div>
    );
  }

  const recover = mode === 'recover';
  return (
    <div className="auth">
      <LangToggle />
      <div className={`auth-hero ${recover ? 'compact' : ''}`}>
        {!recover && <img src="/icons/app-192.png" alt="" width={76} height={76} />}
        <h1>{recover ? t('Quên mật khẩu') : 'CashKeeper'}</h1>
        <p>{recover ? t('Nhập email, mã khôi phục bạn đã lưu khi đăng ký và mật khẩu mới.') : t('Chụp là ghi. Tiêu gì cũng nhớ.')}</p>
      </div>
      <form className="auth-card" onSubmit={submit}>
        {recover ? (
          <button type="button" className="back-btn" onClick={() => switchMode('signin')}><ChevronLeft size={22} /> {t('Đăng nhập')}</button>
        ) : (
          <Segmented value={mode} onChange={switchMode} options={[['signin', t('Đăng nhập')], ['signup', t('Tạo tài khoản')]]} />
        )}
        {mode === 'signup' && (
          <label className="field"><span className="field-label">{t('Tên của bạn')}</span>
            <input value={name} onChange={event => setName(event.target.value)} autoComplete="name" maxLength={40} required placeholder={t('VD: Lâm')} /></label>
        )}
        <label className="field"><span className="field-label">Email</span>
          <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required placeholder="ban@email.com" /></label>
        {recover && (
          <label className="field"><span className="field-label">{t('Mã khôi phục')}</span>
            <input value={code} onChange={event => setCode(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false}
              required placeholder="XXXX-XXXX-XXXX-XXXX" maxLength={24} /></label>
        )}
        <label className="field"><span className="field-label">{recover ? t('Mật khẩu mới') : t('Mật khẩu')}</span>
          <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            minLength={mode === 'signin' ? 1 : 8} required placeholder={mode === 'signin' ? '' : t('Ít nhất 8 ký tự')} /></label>
        {mode === 'signup' && (
          <label className="field"><span className="field-label">{t('Mã mời')}</span>
            <span className="input-with-action">
              <input value={invite} onChange={event => setInvite(event.target.value)} autoCapitalize="characters" placeholder="ABCD-EFGH" maxLength={20} />
              {!invite && 'clipboard' in navigator && 'readText' in navigator.clipboard && (
                <button type="button" className="text-btn" onClick={async () => {
                  const text = await navigator.clipboard.readText().catch(() => '');
                  const found = /[A-Z0-9]{4}-?[A-Z0-9]{4}/i.exec(text)?.[0];
                  if (found) setInvite(found.toUpperCase());
                }}>{t('Dán')}</button>
              )}
            </span>
            <span className="field-hint">{t('Mã trên QR người giới thiệu gửi bạn, hoặc mã đăng ký của máy chủ.')}</span></label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn primary block large" disabled={busy}>
          {busy ? t('Đang xử lý…') : mode === 'signup' ? t('Tạo tài khoản') : recover ? t('Đặt lại mật khẩu') : t('Đăng nhập')}
        </button>
        {mode === 'signin' && passkeySupported() && (
          <>
            <div className="or-divider"><span>{t('hoặc')}</span></div>
            <button type="button" className="btn soft block large" disabled={busy} onClick={passkey}><ScanFace size={20} /> {t('Đăng nhập bằng passkey')}</button>
          </>
        )}
        {mode === 'signin' && <button type="button" className="text-btn muted center-btn" onClick={() => switchMode('recover')}>{t('Quên mật khẩu?')}</button>}
      </form>
    </div>
  );
}
