import {useEffect, useState} from 'react';
import {ScanFace, Trash2} from 'lucide-react';
import type {Profile} from '../../../shared/types';
import {api} from '../../lib/api';
import {useSession} from '../../session';
import {Field, useConfirm, useToast} from '../../components/ui';
import {addPasskey, passkeySupported, type PasskeyInfo} from '../../lib/passkey';
import {RecoveryCode} from '../../components/Recovery';
import {lang, t} from '../../i18n';

export function AccountPage() {
  const session = useSession();
  const toast = useToast();
  const [name, setName] = useState(session.user.name);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [issued, setIssued] = useState('');
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try { await task(); } catch (error) { toast(error instanceof Error ? error.message : t('Có lỗi xảy ra.'), 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <section className="card">
        <Field label={t('Tên hiển thị')}><input value={name} maxLength={40} onChange={event => setName(event.target.value)} /></Field>
        <button type="button" className="btn primary block" disabled={busy || !name.trim() || name === session.user.name} onClick={() => run(async () => {
          const {user} = await api<{user: Profile}>('/api/me', {method: 'PATCH', json: {name}});
          session.updateUser(user);
          toast(t('Đã đổi tên'));
        })}>{t('Lưu tên')}</button>
      </section>
      <section className="card">
        <Field label={t('Mật khẩu hiện tại')}><input type="password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} /></Field>
        <Field label={t('Mật khẩu mới')} hint={t('Ít nhất 8 ký tự. Các máy khác sẽ phải đăng nhập lại.')}>
          <input type="password" autoComplete="new-password" value={next} onChange={event => setNext(event.target.value)} />
        </Field>
        <button type="button" className="btn soft block" disabled={busy || !current || next.length < 8} onClick={() => run(async () => {
          await api('/api/me/password', {json: {current, next}});
          setCurrent(''); setNext('');
          toast(t('Đã đổi mật khẩu'));
        })}>{t('Đổi mật khẩu')}</button>
      </section>
      <Passkeys />
      <h2 className="group-title" id="recovery">{t('Mã khôi phục')}</h2>
      <section className="card">
        {issued ? <RecoveryCode code={issued} email={session.user.email} /> : (
          <>
            <p className={session.user.hasRecovery ? 'muted' : 'warning-text'}>
              {session.user.hasRecovery
                ? t('Bạn đã có mã khôi phục. Tạo mã mới nếu bạn làm mất mã cũ; mã cũ sẽ ngừng hoạt động.')
                : t('Bạn chưa có mã khôi phục. Nếu quên mật khẩu, bạn sẽ không vào lại được sổ.')}
            </p>
            <Field label={t('Mật khẩu hiện tại')}>
              <input type="password" autoComplete="current-password" value={recoveryPassword} onChange={event => setRecoveryPassword(event.target.value)} />
            </Field>
            <button type="button" className="btn primary block" disabled={busy || !recoveryPassword} onClick={() => run(async () => {
              const result = await api<{recoveryCode: string; user: Profile}>('/api/me/recovery', {json: {password: recoveryPassword}});
              session.updateUser(result.user);
              setRecoveryPassword('');
              setIssued(result.recoveryCode);
            })}>{session.user.hasRecovery ? t('Tạo mã mới') : t('Tạo mã khôi phục')}</button>
          </>
        )}
      </section>
    </div>
  );
}

const day = (time: number) => new Date(time).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN');

/** Passkeys: sign in with Face ID, Touch ID or the phone's screen lock instead of a password. */
function Passkeys() {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<PasskeyInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const supported = passkeySupported();

  useEffect(() => {
    api<{passkeys: PasskeyInfo[]}>('/api/passkeys').then(result => setItems(result.passkeys), () => setItems([]));
  }, []);

  const add = async () => {
    setBusy(true);
    try {
      const next = await addPasskey();
      if (next) {
        setItems(next);
        toast(t('Đã thêm passkey. Lần sau chỉ cần Face ID để đăng nhập.'));
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không tạo được passkey.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: PasskeyInfo) => {
    if (!await confirm(t('Xóa passkey "{name}"?', {name: item.name}), t('Máy dùng passkey này sẽ phải đăng nhập bằng mật khẩu.'))) return;
    try {
      setItems((await api<{passkeys: PasskeyInfo[]}>(`/api/passkeys/${encodeURIComponent(item.id)}`, {method: 'DELETE'})).passkeys);
      toast(t('Đã xóa passkey'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Có lỗi xảy ra.'), 'error');
    }
  };

  return (
    <>
      <h2 className="group-title" id="passkeys">{t('Passkey')}</h2>
      <section className="card">
        <p className="muted">{t('Đăng nhập bằng Face ID hoặc vân tay thay cho mật khẩu. Passkey nằm trong iCloud Keychain nên dùng được trên các máy Apple của bạn.')}</p>
        {items && items.length > 0 && (
          <div className="passkey-list">
            {items.map(item => (
              <div key={item.id} className="passkey-row">
                <ScanFace size={22} />
                <span className="passkey-copy"><strong>{item.name}</strong>
                  <small>{item.lastUsedAt ? t('Thêm {date} · dùng lần cuối {last}', {date: day(item.createdAt), last: day(item.lastUsedAt)}) : t('Thêm {date}', {date: day(item.createdAt)})}</small></span>
                <button type="button" className="round-btn small" aria-label={t('Xóa passkey "{name}"?', {name: item.name})} onClick={() => remove(item)}><Trash2 size={17} /></button>
              </div>
            ))}
          </div>
        )}
        {supported ? (
          <button type="button" className="btn primary block" disabled={busy || !items} onClick={add}><ScanFace size={18} /> {t('Thêm passkey cho máy này')}</button>
        ) : <p className="warning-text small">{t('Trình duyệt này chưa hỗ trợ passkey.')}</p>}
      </section>
    </>
  );
}
