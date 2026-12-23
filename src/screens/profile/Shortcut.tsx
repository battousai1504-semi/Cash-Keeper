import {useEffect, useState} from 'react';
import {BellRing, Check, Copy, KeyRound, RefreshCw, Send, Smartphone} from 'lucide-react';
import {api} from '../../lib/api';
import {dateTime} from '../../lib/format';
import {currentSubscription, pushUnavailable, type PushSettings} from '../../lib/push';
import {Segmented, Toggle, useConfirm, useToast} from '../../components/ui';
import {lang, pick, t} from '../../i18n';

interface Status {enabled: boolean; createdAt: number | null; lastUsedAt: number | null}

function Step({n, title, children}: {n: number; title: string; children: React.ReactNode}) {
  return (
    <li className="step">
      <span className="step-n">{n}</span>
      <div><strong>{title}</strong><div className="step-body">{children}</div></div>
    </li>
  );
}

type Tab = 'scan' | 'nudge';

/** Each guide has its own secret link, so renewing one never breaks the other. */
function useSecretLink(path: string, warning: string) {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<Status | null>(null);
  const [url, setUrl] = useState('');
  const create = async () => {
    if (status?.enabled && !await confirm(t('Tạo liên kết mới?'), warning, t('Tạo mới'), false)) return;
    try {
      const result = await api<{url: string}>(path, {method: 'POST'});
      setUrl(result.url);
      setStatus({enabled: true, createdAt: Date.now(), lastUsedAt: null});
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không tạo được liên kết.'), 'error');
    }
  };
  return {status, setStatus, url, create};
}
type SecretLink = ReturnType<typeof useSecretLink>;

function LinkBox({link, note}: {link: SecretLink; note: string}) {
  const {url} = link;
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast(t('Đã sao chép liên kết'));
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <p>{note}</p>
      {url ? (
        <div className="secret-box">
          <code>{url}</code>
          <button type="button" className="btn primary block" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />} {t('Sao chép liên kết')}</button>
        </div>
      ) : (
        <button type="button" className="btn primary block" onClick={link.create}>
          {link.status?.enabled ? <><RefreshCw size={18} /> {t('Tạo lại liên kết')}</> : <><KeyRound size={18} /> {t('Tạo liên kết phím tắt')}</>}
        </button>
      )}
      {link.status?.enabled && !url && (
        <p className="small muted">
          {link.status.lastUsedAt ? t('Đã có liên kết, dùng lần cuối {time}.', {time: dateTime(link.status.lastUsedAt)}) : t('Đã có liên kết.')}{' '}
          {t('Vì lý do bảo mật, liên kết chỉ hiện một lần. Tạo lại nếu cần dán vào máy khác.')}
        </p>
      )}
    </>
  );
}

/** Profile › Shortcuts & automation: the quick-scan shortcut and the "after a banking app" reminder. */
export function ShortcutPage({initial = 'scan'}: {initial?: Tab}) {
  const [tab, setTab] = useState<Tab>(initial);
  // Both links live here so a link just created survives switching tabs: it is shown only once.
  const scan = useSecretLink('/api/shortcut', t('Liên kết cũ trong phím tắt sẽ ngừng hoạt động. Bạn cần dán liên kết mới vào phím tắt.'));
  const nudge = useSecretLink('/api/shortcut/nudge', t('Liên kết cũ trong tự động hoá sẽ ngừng hoạt động. Bạn cần dán liên kết mới vào tự động hoá.'));
  const setScan = scan.setStatus;
  useEffect(() => { api<Status>('/api/shortcut').then(setScan, () => setScan({enabled: false, createdAt: null, lastUsedAt: null})); }, [setScan]);
  return (
    <div className="stack guide">
      <Segmented value={tab} onChange={setTab} options={[['scan', t('Quét nhanh')], ['nudge', t('Nhắc ghi chép')]]} />
      {tab === 'scan' ? <ScanGuide link={scan} /> : <NudgeGuide link={nudge} />}
    </div>
  );
}

function ScanGuide({link}: {link: SecretLink}) {
  return (
    <>
      <section className="card hero-card">
        <Smartphone size={34} />
        <div>
          <strong>{t('Chuyển khoản xong, gõ 3 cái sau lưng iPhone')}</strong>
          <p>{t('Phím tắt chụp màn hình, đọc số tiền và mở trang phân loại. Bạn chỉ cần chọn danh mục rồi bấm Lưu. Ảnh chuyển khoản được lưu kèm giao dịch.')}</p>
        </div>
      </section>

      <ol className="steps">
        <Step n={1} title={t('Tạo liên kết riêng của bạn')}>
          <LinkBox link={link} note={t('Liên kết này chứa mã bí mật để phím tắt ghi vào sổ của bạn. Đừng gửi cho người khác.')} />
        </Step>
        <Step n={2} title={t('Tạo phím tắt trong app Phím tắt')}>
          {pick(
            <p>Mở app <b>Phím tắt</b>, chạm <b>+</b>, đặt tên <b>CashKeeper quét nhanh</b>, rồi thêm lần lượt 4 tác vụ:</p>,
            <p>Open the <b>Shortcuts</b> app, tap <b>+</b>, name it <b>CashKeeper quick scan</b>, then add these 4 actions in order:</p>,
          )}
          {pick(
            <ol className="actions-list">
              <li><b>Chụp ảnh màn hình</b> <span className="muted">(Take Screenshot)</span></li>
              <li><b>Trích xuất văn bản từ ảnh</b> <span className="muted">(Extract Text from Image)</span>. Đầu vào là <i>Ảnh màn hình</i>.</li>
              <li><b>Nhận nội dung của URL</b> <span className="muted">(Get Contents of URL)</span>:
                <ul>
                  <li>URL: dán liên kết ở bước 1.</li>
                  <li>Chạm <b>⌄</b> để mở rộng. <b>Phương thức</b>: <code>POST</code>.</li>
                  <li><b>Phần thân yêu cầu</b>: <b>Biểu mẫu</b>. Thêm 2 trường:
                    <br />• <b>Tệp</b>: khóa <code>photo</code>, giá trị <i>Ảnh màn hình</i>.
                    <br />• <b>Văn bản</b>: khóa <code>text</code>, giá trị <i>Văn bản</i> (kết quả trích xuất).</li>
                </ul>
              </li>
              <li><b>Mở URL</b> <span className="muted">(Open URLs)</span>. Đầu vào là <i>Nội dung của URL</i>.</li>
            </ol>,
            <ol className="actions-list">
              <li><b>Take Screenshot</b></li>
              <li><b>Extract Text from Image</b>, with <i>Screenshot</i> as the input.</li>
              <li><b>Get Contents of URL</b>:
                <ul>
                  <li>URL: paste the link from step 1.</li>
                  <li>Tap <b>⌄</b> to expand. <b>Method</b>: <code>POST</code>.</li>
                  <li><b>Request Body</b>: <b>Form</b>. Add 2 fields:
                    <br />• <b>File</b>: key <code>photo</code>, value <i>Screenshot</i>.
                    <br />• <b>Text</b>: key <code>text</code>, value <i>Text</i> (the extracted text).</li>
                </ul>
              </li>
              <li><b>Open URLs</b>, with <i>Contents of URL</i> as the input.</li>
            </ol>,
          )}
          <p className="small muted">{pick(
            <>Chạy thử phím tắt một lần. Khi iPhone hỏi có cho gửi dữ liệu không, chọn <b>Luôn cho phép</b>.</>,
            <>Run the shortcut once. When iPhone asks whether it may send data, choose <b>Always Allow</b>.</>,
          )}</p>
        </Step>
        <Step n={3} title={t('Gán vào chạm mặt lưng')}>
          {pick(
            <p><b>Cài đặt</b> → <b>Trợ năng</b> → <b>Cảm ứng</b> → <b>Chạm vào mặt sau</b> → <b>Chạm ba lần</b> → chọn <b>CashKeeper quét nhanh</b>.</p>,
            <p><b>Settings</b> → <b>Accessibility</b> → <b>Touch</b> → <b>Back Tap</b> → <b>Triple Tap</b> → choose <b>CashKeeper quick scan</b>.</p>,
          )}
        </Step>
        <Step n={4} title={t('Dùng thử')}>
          <p>{t('Chuyển khoản xong, để nguyên màn hình chuyển tiền thành công rồi gõ 3 cái vào lưng máy. Safari mở trang có sẵn số tiền, thời gian và nội dung. Chọn danh mục rồi bấm Lưu.')}</p>
          <p className="small muted">{t('Nếu bạn đóng trang trước khi lưu, ảnh vẫn nằm ở mục Chờ phân loại trên màn hình chính.')}</p>
        </Step>
      </ol>
    </>
  );
}

function NudgeGuide({link}: {link: SecretLink}) {
  const toast = useToast();
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [onDevice, setOnDevice] = useState<boolean | null>(null);
  const {setStatus} = link;
  useEffect(() => {
    api<PushSettings>('/api/push').then(result => {
      setSettings(result);
      setStatus({enabled: !!result.nudgeLinkAt, createdAt: result.nudgeLinkAt, lastUsedAt: result.nudgeCalledAt});
    }, () => {});
    currentSubscription().then(subscription => setOnDevice(!!subscription && Notification.permission === 'granted'));
  }, [setStatus]);

  const toggle = async (nudges: boolean) => {
    if (!settings) return;
    setSettings({...settings, nudges});
    try {
      await api('/api/push', {method: 'PATCH', json: {nudges}});
    } catch (error) {
      setSettings(settings);
      toast(error instanceof Error ? error.message : t('Không lưu được.'), 'error');
    }
  };
  const test = async () => {
    try {
      await api('/api/push/test', {json: {kind: 'nudge', lang}});
      toast(t('Đã gửi. Thông báo sẽ hiện sau vài giây.'));
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Chưa gửi được.'), 'error');
    }
  };

  return (
    <>
      <section className="card hero-card">
        <BellRing size={34} />
        <div>
          <strong>{t('Rời app ngân hàng, CashKeeper nhắc bạn ghi lại')}</strong>
          <p>{t('Khi bạn thoát app ngân hàng hoặc ví điện tử, iPhone báo cho CashKeeper. Nếu bạn chưa ghi khoản nào, một thông báo sẽ hỏi bạn có quên ghi gì không. Chạm vào là mở ngay màn ghi chi tiêu.')}</p>
        </div>
      </section>

      <section className="card">
        <div className="toggle-row">
          <span>{t('Nhắc sau khi dùng app ngân hàng')}</span>
          <Toggle checked={!!settings?.nudges} onChange={toggle} label={t('Nhắc sau khi dùng app ngân hàng')} />
        </div>
        <p className="small muted">{settings?.nudgeCalledAt
          ? t('Tự động hoá gọi tới lần cuối {time}.', {time: dateTime(settings.nudgeCalledAt)})
          : t('Chưa nhận được lần gọi nào từ tự động hoá.')}</p>
        {settings?.nudgeSilent && <p className="warning-text small">{t('Đã hơn 7 ngày tự động hoá không gọi tới, có thể nó đang giữ liên kết cũ. Hãy tạo liên kết ở bước 1 rồi dán vào ô URL của tự động hoá.')}</p>}
        {(pushUnavailable() || onDevice === false) && (
          <p className="warning-text small">{pushUnavailable() === 'ios-browser'
            ? t('Thông báo chỉ hoạt động khi mở CashKeeper từ màn hình chính.')
            : t('Hãy bật thông báo trên máy này ở Cá nhân › Thông báo, nếu không sẽ không nhận được lời nhắc.')}</p>
        )}
      </section>

      <ol className="steps">
        <Step n={1} title={t('Tạo liên kết riêng của bạn')}>
          <LinkBox link={link} note={t('Liên kết này chỉ dùng để nhắc ghi, tách riêng với liên kết quét nhanh. Đừng gửi cho người khác.')} />
        </Step>
        <Step n={2} title={t('Tạo tự động hoá trong app Phím tắt')}>
          {pick(
            <ol className="actions-list">
              <li>Mở app <b>Phím tắt</b>, chọn tab <b>Tự động hoá</b> <span className="muted">(Automation)</span>, chạm <b>+</b>.</li>
              <li>Chọn <b>Ứng dụng</b> <span className="muted">(App)</span>.</li>
              <li>Chạm <b>Chọn</b>, đánh dấu các app ngân hàng và ví bạn hay dùng (VD: VCB Digibank, MB Bank, Techcombank, MoMo, ZaloPay), rồi chạm <b>Xong</b>.</li>
              <li>Bỏ chọn <b>Được mở</b>, chọn <b>Được đóng</b> <span className="muted">(Is Closed)</span>. Chọn <b>Chạy ngay lập tức</b> <span className="muted">(Run Immediately)</span> và tắt <b>Thông báo khi chạy</b> <span className="muted">(Notify When Run)</span>. Chạm <b>Tiếp</b>.</li>
              <li>Chọn <b>Tự động hoá trống mới</b> <span className="muted">(New Blank Automation)</span>, thêm tác vụ <b>Nhận nội dung của URL</b> <span className="muted">(Get Contents of URL)</span> và dán liên kết ở bước 1 vào ô URL. Không cần chỉnh gì thêm. Chạm <b>Xong</b>.</li>
            </ol>,
            <ol className="actions-list">
              <li>Open the <b>Shortcuts</b> app, go to the <b>Automation</b> tab and tap <b>+</b>.</li>
              <li>Choose <b>App</b>.</li>
              <li>Tap <b>Choose</b>, tick the banking and wallet apps you use, then tap <b>Done</b>.</li>
              <li>Untick <b>Is Opened</b>, tick <b>Is Closed</b>. Choose <b>Run Immediately</b> and turn off <b>Notify When Run</b>. Tap <b>Next</b>.</li>
              <li>Choose <b>New Blank Automation</b>, add the <b>Get Contents of URL</b> action and paste the link from step 1 as the URL. Nothing else to change. Tap <b>Done</b>.</li>
            </ol>,
          )}
          <p className="small muted">{t('Lần đầu chạy, nếu iPhone hỏi có cho gửi dữ liệu không, chọn Luôn cho phép.')}</p>
        </Step>
        <Step n={3} title={t('Dùng thử')}>
          <p>{t('Mở một app ngân hàng rồi thoát ra. Vài giây sau CashKeeper sẽ nhắc. Bạn cũng có thể xem trước lời nhắc:')}</p>
          <button type="button" className="btn soft block" disabled={!onDevice} onClick={test}><Send size={18} /> {t('Gửi thử lời nhắc')}</button>
          <p className="small muted">{t('CashKeeper không nhắc khi bạn vừa ghi khoản nào trong 10 phút, khi đã nhắc trong 30 phút qua, hoặc từ 23:00 đến 7:00. Mỗi ngày nhắc tối đa 6 lần.')}</p>
        </Step>
      </ol>
    </>
  );
}
