import {useEffect, useState, type ReactNode} from 'react';
import {Check, ChevronDown, Copy, Ellipsis, Monitor, PlusSquare, Share, Smartphone, ToggleRight} from 'lucide-react';
import {QrCode} from '../components/QrCode';
import {LangToggle} from '../components/ui';
import {canPromptInstall, installLink, onInstallPrompt, promptInstall, type Platform} from '../lib/platform';
import {pick, t} from '../i18n';

const prettyCode = (code: string) => code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;

function Step({n, icon, children}: {n: number; icon?: ReactNode; children: ReactNode}) {
  return (
    <li className="install-step">
      <span className="step-n">{n}</span>
      <span className="install-step-text">{children}</span>
      {icon && <span className="install-step-icon">{icon}</span>}
    </li>
  );
}

function useCopy() {
  const [copied, setCopied] = useState('');
  return {copied, copy: async (text: string, key = text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 2000);
    } catch { /* clipboard not available */ }
  }};
}

/** Shown when the app is opened in a browser instead of from the Home Screen, e.g. after scanning the QR code. */
export function InstallPage({platform, onSkip}: {platform: Exclude<Platform, {kind: 'installed'}>; onSkip: () => void}) {
  const invite = new URLSearchParams(location.search).get('invite')?.toUpperCase().replace(/[^A-Z0-9]/g, '') ?? '';
  const link = installLink(invite);
  const {copied, copy} = useCopy();
  const [promptReady, setPromptReady] = useState(canPromptInstall());
  useEffect(() => onInstallPrompt(() => setPromptReady(true)), []);

  const inviteCard = invite && (
    <div className="install-invite">
      <span>{t('Mã mời')}</span>
      <strong>{prettyCode(invite)}</strong>
      <button type="button" className="btn soft small" onClick={() => copy(invite, 'invite')}>
        {copied === 'invite' ? <><Check size={16} /> {t('Đã chép')}</> : <><Copy size={16} /> {t('Chép mã')}</>}
      </button>
      <small>{t('Mã sẽ tự điền khi bạn tạo tài khoản. Nếu không thấy, dán mã này vào ô “Mã mời”.')}</small>
    </div>
  );

  let body: ReactNode;
  if (platform.kind === 'desktop') {
    body = (
      <div className="install-desktop">
        <div className="qr-frame"><QrCode value={link} size={248} /></div>
        <ol className="install-steps">
          <Step n={1} icon={<Smartphone size={20} />}>{pick(<>Mở <b>Camera</b> trên iPhone, hướng vào mã QR.</>, <>Open the <b>Camera</b> on your iPhone and point it at the QR code.</>)}</Step>
          <Step n={2}>{pick(<>Chạm vào đường dẫn hiện lên để mở bằng <b>Safari</b>.</>, <>Tap the link that appears to open it in <b>Safari</b>.</>)}</Step>
          <Step n={3} icon={<PlusSquare size={20} />}>{t('Làm theo hướng dẫn trên điện thoại để thêm CashKeeper vào màn hình chính.')}</Step>
        </ol>
        {inviteCard}
        <button type="button" className="btn soft block" onClick={onSkip}><Monitor size={18} /> {t('Dùng trên máy tính')}</button>
      </div>
    );
  } else if (platform.kind === 'in-app') {
    const browser = platform.ios ? 'Safari' : 'Chrome';
    body = (
      <>
        <div className="install-warning">
          <strong>{t('Bạn đang mở trong {app}', {app: platform.app})}</strong>
          <p>{t('Trình duyệt bên trong {app} không cài được ứng dụng. Hãy mở bằng {browser}:', {app: platform.app, browser})}</p>
        </div>
        <ol className="install-steps">
          <Step n={1} icon={<Ellipsis size={20} />}>{pick(<>Chạm nút <b>•••</b> ở góc trên bên phải.</>, <>Tap the <b>•••</b> button in the top right corner.</>)}</Step>
          <Step n={2}>{pick(<>Chọn <b>{platform.ios ? 'Mở bằng Safari' : 'Mở bằng trình duyệt'}</b> (hoặc <i>Mở trong trình duyệt</i>).</>,
            <>Choose <b>{platform.ios ? 'Open in Safari' : 'Open in browser'}</b> (or <i>Open in external browser</i>).</>)}</Step>
        </ol>
        <button type="button" className="btn primary block" onClick={() => copy(link, 'link')}>
          {copied === 'link' ? <><Check size={18} /> {t('Đã chép, dán vào {browser}', {browser})}</> : <><Copy size={18} /> {t('Sao chép liên kết')}</>}
        </button>
        {inviteCard}
      </>
    );
  } else if (platform.kind === 'android') {
    body = (
      <>
        {promptReady ? (
          <button type="button" className="btn primary block large" onClick={() => promptInstall().then(ok => ok && onSkip())}>{t('Cài đặt CashKeeper')}</button>
        ) : (
          <ol className="install-steps">
            <Step n={1} icon={<Ellipsis size={20} className="rotate-90" />}>{pick(<>Chạm nút <b>⋮</b> ở góc trên bên phải Chrome.</>, <>Tap <b>⋮</b> in the top right corner of Chrome.</>)}</Step>
            <Step n={2} icon={<PlusSquare size={20} />}>{pick(<>Chọn <b>Thêm vào màn hình chính</b> hoặc <b>Cài đặt ứng dụng</b>.</>, <>Choose <b>Add to Home screen</b> or <b>Install app</b>.</>)}</Step>
            <Step n={3}>{pick(<>Mở <b>CashKeeper</b> từ màn hình chính.</>, <>Open <b>CashKeeper</b> from your Home screen.</>)}</Step>
          </ol>
        )}
        {inviteCard}
      </>
    );
  } else {
    const safari = platform.kind === 'ios-safari';
    const modern = safari && platform.version >= 26;
    const browser = platform.kind === 'ios-other' ? platform.browser : 'Safari';
    body = (
      <>
        <ol className="install-steps">
          {modern ? (
            <>
              <Step n={1} icon={<Ellipsis size={20} />}>{pick(<>Chạm nút <b>•••</b> ở góc dưới bên phải Safari.</>, <>Tap the <b>•••</b> button in the bottom right of Safari.</>)}</Step>
              <Step n={2} icon={<Share size={20} />}>{pick(<>Chọn <b>Chia sẻ</b>.</>, <>Choose <b>Share</b>.</>)}</Step>
            </>
          ) : (
            <Step n={1} icon={<Share size={20} />}>{safari
              ? pick(<>Chạm nút <b>Chia sẻ</b> ở thanh dưới cùng.</>, <>Tap the <b>Share</b> button in the bottom bar.</>)
              : pick(<>Chạm nút <b>Chia sẻ</b> trên thanh địa chỉ của {browser}.</>, <>Tap the <b>Share</b> button in {browser}'s address bar.</>)}</Step>
          )}
          <Step n={modern ? 3 : 2} icon={<PlusSquare size={20} />}>{pick(<>Kéo xuống, chọn <b>Thêm vào MH chính</b>.</>, <>Scroll down and choose <b>Add to Home Screen</b>.</>)}</Step>
          <Step n={modern ? 4 : 3} icon={<ToggleRight size={20} />}>{pick(<>Nếu thấy <b>Mở dưới dạng ứng dụng web</b>, hãy bật lên. Chạm <b>Thêm</b>.</>,
            <>If you see <b>Open as Web App</b>, turn it on. Tap <b>Add</b>.</>)}</Step>
          <Step n={modern ? 5 : 4}>{pick(<>Mở <b>CashKeeper</b> từ màn hình chính và đăng nhập.</>, <>Open <b>CashKeeper</b> from your Home Screen and sign in.</>)}</Step>
        </ol>
        {platform.kind === 'ios-other' && <p className="muted small center">{t('Mẹo: mở bằng Safari sẽ ổn định nhất trên iPhone.')}</p>}
        {inviteCard}
        {safari && <div className={`install-pointer ${modern ? 'right' : ''}`} aria-hidden="true"><ChevronDown size={34} strokeWidth={3} /></div>}
      </>
    );
  }

  return (
    <div className={`install ${platform.kind}`}>
      <LangToggle />
      <header className="install-head">
        <img src="/icons/app-192.png" alt="" width={84} height={84} />
        <h1>{t('Cài CashKeeper')}</h1>
        <p>{platform.kind === 'desktop' ? t('Quét mã bằng iPhone để cài ứng dụng.') : t('Không cần App Store. Thêm vào màn hình chính để dùng như ứng dụng thật.')}</p>
      </header>
      {body}
      {platform.kind !== 'desktop' && <button type="button" className="text-btn muted center-btn" onClick={onSkip}>{t('Dùng luôn trên trình duyệt')}</button>}
    </div>
  );
}
