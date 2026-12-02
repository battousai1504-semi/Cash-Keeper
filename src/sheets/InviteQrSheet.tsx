import {useEffect, useState} from 'react';
import {Check, Copy, Share} from 'lucide-react';
import {api} from '../lib/api';
import {installLink} from '../lib/platform';
import {shortDate} from '../lib/format';
import {QrCode} from '../components/QrCode';
import {SimpleSheet} from '../components/ui';
import {dateKey} from '../../shared/dates';
import {t} from '../i18n';

interface Invite {code: string; expiresAt: number}

/**
 * QR code that installs the app. It carries the user's invite so a friend can create their own account
 * even when the server requires a signup code. Their data stays separate.
 */
export function InviteQrSheet() {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    (async () => {
      const current = await api<{invite: Invite | null}>('/api/invite');
      const fresh = current.invite && current.invite.expiresAt > Date.now() + 86400_000 ? current.invite
        : (await api<{invite: Invite}>('/api/invite', {method: 'POST'})).invite;
      setInvite(fresh);
    })().catch(failure => setError(failure instanceof Error ? failure.message : t('Không tạo được mã mời.')));
  }, []);

  const link = installLink(invite?.code);
  const share = async () => {
    const text = t('Cài CashKeeper để ghi chi tiêu bằng ảnh: {link}', {link});
    if (navigator.share) await navigator.share({text}).catch(() => {});
    else {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    }
  };
  return (
    <SimpleSheet title={t('Chia sẻ app')}>
      <div className="invite-qr">
        <p className="muted center">{t('Bạn bè mở Camera trên iPhone, quét mã này để cài CashKeeper và tạo tài khoản riêng của họ.')}</p>
        <div className="qr-frame">{invite ? <QrCode value={link} size={260} /> : <div className="qr-placeholder">{error || <span className="spinner" />}</div>}</div>
        {invite && (
          <div className="install-invite inline">
            <span>{t('Mã mời')}</span><strong>{invite.code.slice(0, 4)}-{invite.code.slice(4)}</strong>
            <small>{t('Hết hạn {date}', {date: shortDate(dateKey(new Date(invite.expiresAt)))})}</small>
          </div>
        )}
        <div className="button-row">
          <button type="button" className="btn primary" disabled={!invite} onClick={share}><Share size={18} /> {t('Gửi liên kết')}</button>
          <button type="button" className="btn soft" disabled={!invite} onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
            {copied ? <Check size={18} /> : <Copy size={18} />} {copied ? t('Đã chép') : t('Sao chép')}
          </button>
        </div>
      </div>
    </SimpleSheet>
  );
}
