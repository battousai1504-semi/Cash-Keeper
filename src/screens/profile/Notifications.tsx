import {useEffect, useState} from 'react';
import {BellOff, Send} from 'lucide-react';
import {api} from '../../lib/api';
import {currentSubscription, disablePush, enablePush, pushUnavailable, tzOffset, type PushSettings} from '../../lib/push';
import {Toggle, useToast} from '../../components/ui';
import {lang, t} from '../../i18n';

const HOURS = [19, 20, 21, 22];

export function NotificationsPage() {
  const toast = useToast();
  const unavailable = pushUnavailable();
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [onDevice, setOnDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const denied = !unavailable && Notification.permission === 'denied';

  useEffect(() => {
    api<PushSettings>('/api/push').then(setSettings, () => {});
    currentSubscription().then(subscription => setOnDevice(!!subscription && Notification.permission === 'granted'));
  }, []);

  const save = async (next: Partial<Pick<PushSettings, 'reminderHour' | 'budgetAlerts'>>) => {
    if (!settings) return;
    const previous = settings;
    setSettings({...settings, ...next});
    try {
      await api('/api/push', {method: 'PATCH', json: {...next, tzOffset: tzOffset(), lang}});
    } catch (error) {
      setSettings(previous);
      toast(error instanceof Error ? error.message : t('Không lưu được.'), 'error');
    }
  };

  const toggleDevice = async (enable: boolean) => {
    if (!settings || busy) return;
    setBusy(true);
    try {
      if (enable) {
        if (await enablePush(settings.publicKey) === 'denied') {
          toast(t('Bạn chưa cho phép thông báo.'), 'error');
        } else {
          setOnDevice(true);
          // First time on: remind at 21:00 unless a time was already chosen.
          if (settings.reminderHour === null && settings.devices === 0) await save({reminderHour: 21});
          setSettings(current => current && {...current, devices: current.devices + 1});
          toast(t('Đã bật thông báo trên máy này'));
        }
      } else {
        await disablePush();
        setOnDevice(false);
        setSettings(current => current && {...current, devices: Math.max(0, current.devices - 1)});
        toast(t('Đã tắt thông báo trên máy này'));
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không bật được thông báo.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    try {
      await api('/api/push/test', {json: {lang}});
      toast(t('Đã gửi. Thông báo sẽ hiện sau vài giây.'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Chưa gửi được.'), 'error');
    }
  };

  if (unavailable) {
    return (
      <div className="stack">
        <div className="card notice-card">
          <BellOff size={26} />
          <p>{unavailable === 'ios-browser'
            ? t('Trên iPhone, thông báo chỉ hoạt động khi mở CashKeeper từ biểu tượng trên màn hình chính (iOS 16.4 trở lên).')
            : t('Trình duyệt này không hỗ trợ thông báo đẩy.')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="toggle-row">
        <span>{t('Thông báo trên máy này')}</span>
        <Toggle checked={onDevice} onChange={toggleDevice} label={t('Thông báo trên máy này')} />
      </div>
      {denied && <p className="warning-text small">{t('Thông báo đang bị chặn. Vào Cài đặt › Thông báo › CashKeeper để cho phép, rồi bật lại ở đây.')}</p>}

      <h2 className="group-title">{t('Nhắc ghi chép mỗi tối')}</h2>
      <div className="chips wrap" role="group" aria-label={t('Giờ nhắc')}>
        <button type="button" className={`chip ${settings?.reminderHour === null ? 'active' : ''}`} disabled={!settings} onClick={() => save({reminderHour: null})}>{t('Tắt')}</button>
        {HOURS.map(hour => (
          <button key={hour} type="button" className={`chip ${settings?.reminderHour === hour ? 'active' : ''}`} disabled={!settings} onClick={() => save({reminderHour: hour})}>
            {hour}:00
          </button>
        ))}
      </div>
      <p className="muted small">{t('Nếu hôm đó chưa ghi khoản nào, CashKeeper nhắc bạn. Nếu đã ghi, bạn nhận tóm tắt chi tiêu trong ngày và ngân sách còn lại.')}</p>

      <h2 className="group-title">{t('Cảnh báo ngân sách')}</h2>
      <div className="toggle-row">
        <span>{t('Báo khi chạm 80% và 100%')}</span>
        <Toggle checked={!!settings?.budgetAlerts} onChange={value => save({budgetAlerts: value})} label={t('Cảnh báo ngân sách')} />
      </div>
      <p className="muted small">{t('Áp dụng cho ngân sách tháng và hạn mức từng danh mục. Mỗi mức chỉ báo một lần mỗi tháng, trong khoảng 8:00–22:00.')}</p>

      <button type="button" className="btn soft" disabled={!onDevice} onClick={test}><Send size={18} /> {t('Gửi thông báo thử')}</button>
      {settings && settings.devices > (onDevice ? 1 : 0) && (
        <p className="muted small center">{t('Thông báo cũng được gửi tới {n} máy khác của bạn.', {n: settings.devices - (onDevice ? 1 : 0)})}</p>
      )}
    </div>
  );
}
