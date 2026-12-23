import {useState} from 'react';
import type {Profile} from '../../../shared/types';
import {api} from '../../lib/api';
import {useSession} from '../../session';
import {Toggle, useToast} from '../../components/ui';
import {t} from '../../i18n';

export function ScanPage() {
  const session = useSession();
  const toast = useToast();
  const [on, setOn] = useState(session.user.aiScan !== false);

  const change = async (next: boolean) => {
    setOn(next);
    try {
      const {user} = await api<{user: Profile}>('/api/me', {method: 'PATCH', json: {aiScan: next}});
      session.updateUser(user);
    } catch (error) {
      setOn(!next);
      toast(error instanceof Error ? error.message : t('Không lưu được.'), 'error');
    }
  };

  return (
    <div className="stack">
      <div className="toggle-row">
        <span>{t('Đọc ảnh bằng AI')}</span>
        <Toggle checked={on} onChange={change} label={t('Đọc ảnh bằng AI')} />
      </div>
      <p className="muted small">{t('AI đọc số tiền, ngày giờ, nội dung và phân biệt tiền vào hay tiền ra. Mỗi ảnh mất khoảng 3 giây. Bạn vẫn xem lại trước khi lưu.')}</p>
      <p className="muted small">{t('Khi bật, ảnh bạn chọn hoặc quét được gửi tới Cloudflare, cũng là nơi đang lưu ảnh của bạn. Cloudflare không dùng ảnh để huấn luyện AI.')}</p>
      <p className="muted small">{t('Khi tắt, mất mạng hoặc hết lượt trong ngày, điện thoại tự đọc ảnh như trước.')}</p>
    </div>
  );
}
