import {useRef} from 'react';
import {Delete} from 'lucide-react';
import {MAX_AMOUNT} from '../../shared/money';
import {t} from '../i18n';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'del'];

/** Number pad for entering VND amounts, with a quick "000" key like banking apps. */
export function Keypad({value, onChange, onDone, doneLabel, quick = true}: {
  value: number; onChange: (value: number) => void; onDone?: () => void; doneLabel?: string; quick?: boolean;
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
        {[20000, 50000, 100000, 200000, 500000].map(amount => (
          <button key={amount} type="button" onClick={() => set(amount)}>{amount / 1000}K</button>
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
