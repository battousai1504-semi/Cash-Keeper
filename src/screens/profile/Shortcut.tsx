import {useEffect, useState} from 'react';
import {Check, Copy, KeyRound, RefreshCw, Smartphone} from 'lucide-react';
import {api} from '../../lib/api';
import {dateTime} from '../../lib/format';
import {useConfirm, useToast} from '../../components/ui';
import {pick, t} from '../../i18n';

interface Status {enabled: boolean; createdAt: number | null; lastUsedAt: number | null}

function Step({n, title, children}: {n: number; title: string; children: React.ReactNode}) {
  return (
    <li className="step">
      <span className="step-n">{n}</span>
      <div><strong>{title}</strong><div className="step-body">{children}</div></div>
    </li>
  );
}

export function ShortcutPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<Status | null>(null);
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { api<Status>('/api/shortcut').then(setStatus, () => setStatus({enabled: false, createdAt: null, lastUsedAt: null})); }, []);

  const create = async () => {
    if (status?.enabled && !await confirm(t('Tạo liên kết mới?'), t('Liên kết cũ trong phím tắt sẽ ngừng hoạt động. Bạn cần dán liên kết mới vào phím tắt.'), t('Tạo mới'), false)) return;
    try {
      const result = await api<{url: string}>('/api/shortcut', {method: 'POST'});
      setUrl(result.url);
      setStatus({enabled: true, createdAt: Date.now(), lastUsedAt: null});
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Không tạo được liên kết.'), 'error');
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast(t('Đã sao chép liên kết'));
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="stack guide">
      <section className="card hero-card">
        <Smartphone size={34} />
        <div>
          <strong>{t('Chuyển khoản xong, gõ 3 cái sau lưng iPhone')}</strong>
          <p>{t('Phím tắt chụp màn hình, đọc số tiền và mở trang phân loại. Bạn chỉ cần chọn danh mục rồi bấm Lưu. Ảnh chuyển khoản được lưu kèm giao dịch.')}</p>
        </div>
      </section>

      <ol className="steps">
        <Step n={1} title={t('Tạo liên kết riêng của bạn')}>
          <p>{t('Liên kết này chứa mã bí mật để phím tắt ghi vào sổ của bạn. Đừng gửi cho người khác.')}</p>
          {url ? (
            <div className="secret-box">
              <code>{url}</code>
              <button type="button" className="btn primary block" onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />} {t('Sao chép liên kết')}</button>
            </div>
          ) : (
            <button type="button" className="btn primary block" onClick={create}>
              {status?.enabled ? <><RefreshCw size={18} /> {t('Tạo lại liên kết')}</> : <><KeyRound size={18} /> {t('Tạo liên kết phím tắt')}</>}
            </button>
          )}
          {status?.enabled && !url && (
            <p className="small muted">
              {status.lastUsedAt ? t('Đã có liên kết, dùng lần cuối {time}.', {time: dateTime(status.lastUsedAt)}) : t('Đã có liên kết.')}{' '}
              {t('Vì lý do bảo mật, liên kết chỉ hiện một lần. Tạo lại nếu cần dán vào máy khác.')}
            </p>
          )}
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
    </div>
  );
}
