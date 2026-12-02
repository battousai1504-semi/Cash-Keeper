import {useState} from 'react';
import type {Profile} from '../../../shared/types';
import {api} from '../../lib/api';
import {useSession} from '../../session';
import {Field, useToast} from '../../components/ui';
import {RecoveryCode} from '../../components/Recovery';
import {t} from '../../i18n';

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
