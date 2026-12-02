import {useState} from 'react';
import {Check, Copy, KeyRound, Share} from 'lucide-react';
import {t} from '../i18n';

/** Shows a freshly created recovery code with ways to keep it. The code is never shown again. */
export function RecoveryCode({code, email}: {code: string; email: string}) {
  const [copied, setCopied] = useState(false);
  const text = t('Mã khôi phục CashKeeper của {email}: {code}', {email, code});
  return (
    <div className="recovery-card">
      <span className="recovery-icon"><KeyRound size={22} /></span>
      <strong className="recovery-code">{code}</strong>
      <p className="muted small">{t('Lưu mã này vào Ghi chú, trình quản lý mật khẩu hoặc chụp màn hình. Khi quên mật khẩu, bạn cần email và mã này để đặt lại. Mã chỉ hiện một lần.')}</p>
      <div className="button-row">
        <button type="button" className="btn soft" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true))}>
          {copied ? <Check size={18} /> : <Copy size={18} />} {copied ? t('Đã chép') : t('Sao chép')}
        </button>
        <button type="button" className="btn soft" onClick={() => navigator.share ? navigator.share({text}).catch(() => {}) : navigator.clipboard.writeText(text)}>
          <Share size={18} /> {t('Lưu / Gửi')}
        </button>
      </div>
    </div>
  );
}
