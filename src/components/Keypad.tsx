import {useRef} from 'react';
import {Delete} from 'lucide-react';
import {MAX_AMOUNT, compactMoney, formatNumber} from '../../shared/money';
import {t} from '../i18n';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'];

/** Number pad for entering VND amounts, with a quick "000" key like banking apps. */
const QUICK = [20000, 50000, 100000, 200000, 500000];
/** "45K", "1,5Tr", or "1.245K" when the short form would round the amount. */
function label(amount: number): string {
  // compactMoney keeps one decimal below 100 units and none above, so check nothing is rounded away.
  const unit = amount >= 1e9 ? 1e9 : amount >= 1e6 ? 1e6 : 1e3;
  const step = amount / unit >= 100 ? unit : unit / 10;
  return amount % step === 0 ? compactMoney(amount) : `${formatNumber(amount / 1000)}K`;
}

/** `amounts` replaces the default quick row, for example with the person's usual amounts. */
export function Keypad({value, onChange, onDone, doneLabel, quick = true, amounts = QUICK}: {
  value: number; onChange: (value: number) => void; onDone?: () => void; doneLabel?: string; quick?: boolean; amounts?: number[];
}) {
  // Keep the latest value locally so quick taps never build on a stale render.
  const latest = useRef(value);
  latest.current = value;
  const set = (next: number) => {
    latest.current = next;
    onChange(next);
  };
  const press = (key: string) => {
    const current = latest.current;
    if (key === 'del') return set(Math.floor(current / 10));
    const next = Number(String(current || '') + key);
    if (Number.isSafeInteger(next) && next <= MAX_AMOUNT) set(next);
  };
  return (
    <div className="keypad" onPointerDown={event => event.preventDefault()}>
      {quick && <div className="keypad-quick">
        {amounts.map(amount => (
          <button key={amount} type="button" className={amount === value ? 'current' : ''} onClick={() => set(amount)}>{label(amount)}</button>
        ))}
      </div>}
      <div className="keypad-grid">
        {KEYS.map(key => (
          <button key={key} type="button" className={key === 'del' ? 'key-del' : ''} aria-label={key === 'del' ? t('Xóa số') : key}
            onClick={() => press(key)}
            onContextMenu={event => { if (key === 'del') { event.preventDefault(); set(0); } }}>
            {key === 'del' ? <Delete size={24} /> : key}
          </button>
        ))}
      </div>
      {onDone && <button type="button" className="keypad-done" onClick={onDone}>{doneLabel ?? t('Xong')}</button>}
    </div>
  );
}
