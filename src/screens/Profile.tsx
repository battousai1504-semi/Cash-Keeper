import type {ReactNode} from 'react';
import {
  Bell, ChevronLeft, ChevronRight, Cloud, CloudOff, Download, FileSpreadsheet, HandCoins, KeyRound, Languages, LogOut, Palette, PiggyBank,
  QrCode, Repeat, ShieldAlert, Tags, TrendingUp, Zap, Camera, ScanText,
} from 'lucide-react';
import {InviteQrSheet} from '../sheets/InviteQrSheet';
import {useOnline, useStore} from '../store/hooks';
import {useSession} from '../session';
import {useSheets} from '../components/Sheet';
import {Avatar, useActions, useConfirm, useToast} from '../components/ui';
import {CategoriesSheet} from '../sheets/CategoryEditor';
import {api} from '../lib/api';
import {pickImage, squareDataUrl} from '../lib/image';
import {timeOfDay} from '../lib/format';
import {lang, setLang, t} from '../i18n';
import type {Profile as ProfileType} from '../../shared/types';
import {ShortcutPage} from './profile/Shortcut';
import {NotificationsPage} from './profile/Notifications';
import {ScanPage} from './profile/Scan';
import {ThemePage} from './profile/Theme';
import {DataPage, ExportSheet} from './profile/Data';
import {AccountPage} from './profile/Account';
import {SavingsPage} from '../tools/Savings';
import {DebtsPage} from '../tools/Debts';
import {RecurringPage} from '../tools/Recurring';
import {InvestmentsPage} from '../tools/Investments';

const PAGES: Record<string, {title: string; render: () => ReactNode}> = {
  shortcut: {title: t('Phím tắt & tự động hoá'), render: () => <ShortcutPage />},
  nudge: {title: t('Phím tắt & tự động hoá'), render: () => <ShortcutPage initial="nudge" />},
  notifications: {title: t('Thông báo'), render: () => <NotificationsPage />},
  scan: {title: t('Đọc ảnh bằng AI'), render: () => <ScanPage />},
  theme: {title: t('Giao diện'), render: () => <ThemePage />},
  data: {title: t('Sao lưu & dữ liệu'), render: () => <DataPage />},
  account: {title: t('Tài khoản'), render: () => <AccountPage />},
  savings: {title: t('Sổ tiết kiệm'), render: () => <SavingsPage />},
  debts: {title: t('Vay & cho vay'), render: () => <DebtsPage />},
  recurring: {title: t('Giao dịch định kỳ'), render: () => <RecurringPage />},
  investments: {title: t('Danh mục đầu tư'), render: () => <InvestmentsPage />},
};
export const hasProfilePage = (page: string) => Object.hasOwn(PAGES, page);

export function Row({icon, color, title, detail, onClick, danger}: {icon: ReactNode; color?: string; title: string; detail?: ReactNode; onClick: () => void; danger?: boolean}) {
  return (
    <button type="button" className={`settings-row ${danger ? 'danger' : ''}`} onClick={onClick}>
      <span className="settings-icon" style={{background: color}}>{icon}</span>
      <span className="settings-title">{title}</span>
      {detail !== undefined && <span className="settings-detail">{detail}</span>}
      {!danger && <ChevronRight size={18} className="chevron" />}
    </button>
  );
}

export function Profile({page, setPage}: {page: string; setPage: (page: string) => void}) {
  const store = useStore();
  const session = useSession();
  const sheets = useSheets();
  const toast = useToast();
  const confirm = useConfirm();
  const actions = useActions();
  const online = useOnline();

  if (page && PAGES[page]) {
    return (
      <div className="screen subpage">
        <header className="nav-header">
          <button type="button" className="back-btn" onClick={() => setPage('')}><ChevronLeft size={24} /> {t('Cá nhân')}</button>
        </header>
        <h1 className="large-title">{PAGES[page].title}</h1>
        {PAGES[page].render()}
      </div>
    );
  }

  const changeAvatar = async () => {
    const file = await pickImage('library');
    if (!file) return;
    try {
      const avatar = await squareDataUrl(file, 256);
      const {user} = await api<{user: ProfileType}>('/api/me', {method: 'PATCH', json: {avatar}});
      session.updateUser(user);
      toast(t('Đã đổi ảnh đại diện'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không đổi được ảnh.'), 'error');
    }
  };

  const syncText = store.status === 'syncing' ? t('Đang đồng bộ…')
    : store.status === 'offline' || !online ? (store.pending ? t('Ngoại tuyến · {n} thay đổi chờ gửi', {n: store.pending}) : t('Ngoại tuyến'))
    : store.status === 'error' ? store.error
    : store.lastSyncAt ? t('Đã đồng bộ lúc {time}', {time: timeOfDay(store.lastSyncAt)}) : t('Chưa đồng bộ');

  const chooseLanguage = () => actions([
    {label: 'Tiếng Việt', onSelect: () => { if (lang !== 'vi') setLang('vi'); }},
    {label: 'English', onSelect: () => { if (lang !== 'en') setLang('en'); }},
  ], t('Ngôn ngữ'));

  return (
    <div className="screen profile">
      <section className="profile-head">
        <button type="button" className="avatar-edit" onClick={changeAvatar} aria-label={t('Đổi ảnh đại diện')}>
          <Avatar name={session.user.name} src={session.user.avatar} size={84} />
          <span className="avatar-badge"><Camera size={14} /></span>
        </button>
        <h1>{session.user.name}</h1>
        <p>{session.user.email}</p>
        <button type="button" className={`sync-pill ${store.status}`} onClick={() => store.sync()}>
          {store.status === 'offline' || !online ? <CloudOff size={15} /> : <Cloud size={15} />} {syncText}
        </button>
      </section>

      {!session.user.hasRecovery && (
        <button type="button" className="recovery-banner" onClick={() => setPage('account')}>
          <ShieldAlert size={22} />
          <span><strong>{t('Tạo mã khôi phục')}</strong><small>{t('Để lấy lại tài khoản nếu quên mật khẩu.')}</small></span>
          <ChevronRight size={18} />
        </button>
      )}

      <div className="settings-group">
        <Row icon={<Zap size={18} />} color="#FF9F0A" title={t('Phím tắt & tự động hoá')} onClick={() => setPage('shortcut')} />
        <Row icon={<Bell size={18} />} color="#FF453A" title={t('Thông báo')} onClick={() => setPage('notifications')} />
        <Row icon={<QrCode size={18} />} color="#0A84FF" title={t('Chia sẻ app')} onClick={() => sheets.open(<InviteQrSheet />, {full: true})} />
      </div>

      <h2 className="group-title">{t('Công cụ')}</h2>
      <div className="settings-group">
        <Row icon={<PiggyBank size={18} />} color="#FF6FA8" title={t('Sổ tiết kiệm')} onClick={() => setPage('savings')} />
        <Row icon={<HandCoins size={18} />} color="#A2845E" title={t('Vay & cho vay')} onClick={() => setPage('debts')} />
        <Row icon={<Repeat size={18} />} color="#5E5CE6" title={t('Giao dịch định kỳ')} onClick={() => setPage('recurring')} />
        <Row icon={<TrendingUp size={18} />} color="#0A84FF" title={t('Danh mục đầu tư')} onClick={() => setPage('investments')} />
      </div>

      <h2 className="group-title">{t('Tùy chỉnh')}</h2>
      <div className="settings-group">
        <Row icon={<Tags size={18} />} color="#BF5AF2" title={t('Danh mục & sticker')} onClick={() => sheets.open(<CategoriesSheet />, {full: true})} />
        <Row icon={<ScanText size={18} />} color="#34C759" title={t('Đọc ảnh bằng AI')} detail={session.user.aiScan === false ? t('Tắt') : t('Bật')} onClick={() => setPage('scan')} />
        <Row icon={<Palette size={18} />} color="#64D2FF" title={t('Giao diện')} onClick={() => setPage('theme')} />
        <Row icon={<Languages size={18} />} color="#30B0C7" title={t('Ngôn ngữ')} detail={lang === 'en' ? 'English' : 'Tiếng Việt'} onClick={chooseLanguage} />
      </div>

      <h2 className="group-title">{t('Dữ liệu')}</h2>
      <div className="settings-group">
        <Row icon={<FileSpreadsheet size={18} />} color="#1FA347" title={t('Xuất Excel')} onClick={() => sheets.open(<ExportSheet />, {full: true})} />
        <Row icon={<Download size={18} />} color="#8E8E93" title={t('Sao lưu & khôi phục')} onClick={() => setPage('data')} />
      </div>

      <h2 className="group-title">{t('Tài khoản')}</h2>
      <div className="settings-group">
        <Row icon={<KeyRound size={18} />} color="#636366" title={t('Tên, mật khẩu & passkey')} onClick={() => setPage('account')} />
        <Row icon={<LogOut size={18} />} color="#FF453A" title={t('Đăng xuất')} danger onClick={async () => {
          const warning = store.pending ? t('Còn {n} thay đổi chưa gửi lên máy chủ và sẽ mất nếu đăng xuất.', {n: store.pending}) : t('Dữ liệu vẫn được giữ trên máy chủ.');
          if (await confirm(t('Đăng xuất?'), warning, t('Đăng xuất'))) await session.signOut();
        }} />
      </div>
      <p className="footer-note">CashKeeper</p>
    </div>
  );
}
