import {createContext, useCallback, useContext, useRef, useState, type ReactNode} from 'react';
import {AlertTriangle, Check, X} from 'lucide-react';
import type {Category, Member, Wallet} from '../../shared/types';
import {SheetHeader, useCloseSheet, useSheets} from './Sheet';
import {WalletGlyph} from './glyphs';
import {lang, setLang, t} from '../i18n';
import {formatNumber} from '../../shared/money';

// ---------- Toast ----------
export type ToastTone = 'ok' | 'error' | 'warn';
export interface ToastAction {label: string; onSelect: () => void}
type ShowToast = (message: string, tone?: ToastTone, action?: ToastAction) => void;
const ToastContext = createContext<ShowToast>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({children}: {children: ReactNode}) {
  const [toast, setToast] = useState<{message: string; tone: ToastTone; action?: ToastAction; id: number} | null>(null);
  const timer = useRef<number>(0);
  const show = useCallback<ShowToast>((message, tone = 'ok', action) => {
    clearTimeout(timer.current);
    setToast({message, tone, action, id: Date.now()});
    // Leave time to reach the Undo button; warnings need a moment to read.
    timer.current = window.setTimeout(() => setToast(null), action ? 5500 : tone === 'warn' ? 4200 : 2600);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className={`toast ${toast ? 'show' : ''} ${toast?.tone ?? ''} ${toast?.action ? 'has-action' : ''}`} role="status" aria-live="polite">
        {toast && (toast.tone === 'error' ? <X size={18} /> : toast.tone === 'warn' ? <AlertTriangle size={18} /> : <Check size={18} />)}
        <span>{toast?.message}</span>
        {toast?.action && (
          <button type="button" className="toast-action" onClick={() => {
            const action = toast.action!;
            clearTimeout(timer.current);
            setToast(null);
            action.onSelect();
          }}>{toast.action.label}</button>
        )}
      </div>
    </ToastContext.Provider>
  );
}

// ---------- Controls ----------
export function Segmented<T extends string>({value, options, onChange, size}: {
  value: T; options: [T, ReactNode][]; onChange: (value: T) => void; size?: 'small';
}) {
  const index = Math.max(0, options.findIndex(([key]) => key === value));
  return (
    <div className={`segmented ${size === 'small' ? 'small' : ''}`} style={{'--count': options.length, '--index': index} as React.CSSProperties}>
      <span className="segmented-thumb" aria-hidden="true" />
      {options.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={key === value} className={key === value ? 'current' : ''} onClick={() => onChange(key)}>{label}</button>
      ))}
    </div>
  );
}

export function WalletChips({wallets, value, onChange, allLabel = t('Tất cả')}: {
  wallets: Wallet[]; value: string; onChange: (id: string) => void; allLabel?: string;
}) {
  return (
    <div className="chips" role="group" aria-label={t('Lọc theo ví')}>
      {allLabel && <button type="button" className={`chip ${value === '' ? 'active' : ''}`} onClick={() => onChange('')}>
        <WalletGlyph icon="all" size={16} /> {allLabel}
      </button>}
      {wallets.map(wallet => (
        <button key={wallet.id} type="button" className={`chip ${value === wallet.id ? 'active' : ''}`} onClick={() => onChange(wallet.id)}
          style={{'--chip-color': wallet.color} as React.CSSProperties}>
          <WalletGlyph icon={wallet.icon} size={16} /> {wallet.name}
        </button>
      ))}
    </div>
  );
}

export function CategoryIcon({category, size = 44, photoUrl}: {category?: Category; size?: number; photoUrl?: string}) {
  const color = category?.color ?? '#8E8E93';
  return (
    <span className="category-icon" style={{'--c': color, width: size, height: size, fontSize: size * 0.5} as React.CSSProperties}>
      {photoUrl ? <img src={photoUrl} alt="" /> : category?.emoji || '✨'}
    </span>
  );
}

export function Avatar({member, name, size = 40, src}: {member?: Member; name?: string; size?: number; src?: string | null}) {
  const label = member?.name ?? name ?? '?';
  const image = src ?? member?.avatar;
  const hue = [...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return (
    <span className="avatar" style={{width: size, height: size, fontSize: size * 0.42, background: image ? undefined : `hsl(${hue} 55% 45%)`}}>
      {image ? <img src={image} alt="" /> : label.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Empty({icon, title, text, action}: {icon?: ReactNode; title: string; text?: string; action?: ReactNode}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Field({label, children, hint}: {label: string; children: ReactNode; hint?: ReactNode}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

// ---------- Confirm / action sheets ----------
interface Action {label: string; danger?: boolean; onSelect: () => void | Promise<void>}

function ActionList({title, message, actions}: {title?: string; message?: string; actions: Action[]}) {
  const close = useCloseSheet();
  return (
    <div className="action-sheet">
      {(title || message) && <div className="action-head">{title && <strong>{title}</strong>}{message && <p>{message}</p>}</div>}
      <div className="action-group">
        {actions.map(action => (
          <button key={action.label} type="button" className={action.danger ? 'danger' : ''} onClick={async () => { close(); await action.onSelect(); }}>
            {action.label}
          </button>
        ))}
      </div>
      <button type="button" className="action-cancel" onClick={close}>{t('Hủy')}</button>
    </div>
  );
}

export function useActions() {
  const sheets = useSheets();
  return useCallback((actions: Action[], title?: string, message?: string) => {
    sheets.open(<ActionList actions={actions} title={title} message={message} />, {compact: true});
  }, [sheets]);
}

export function useConfirm() {
  const sheets = useSheets();
  return useCallback((title: string, message: string, label = t('Xóa'), danger = true) => new Promise<boolean>(resolve => {
    let done = false;
    const finish = (value: boolean) => { if (!done) { done = true; resolve(value); } };
    sheets.open(<ConfirmBody title={title} message={message} label={label} danger={danger} onDone={finish} />, {compact: true});
  }), [sheets]);
}
function ConfirmBody({title, message, label, danger, onDone}: {title: string; message: string; label: string; danger: boolean; onDone: (value: boolean) => void}) {
  const close = useCloseSheet();
  return (
    <div className="action-sheet">
      <div className="action-head"><strong>{title}</strong><p>{message}</p></div>
      <div className="action-group">
        <button type="button" className={danger ? 'danger' : ''} onClick={() => { onDone(true); close(); }}>{label}</button>
      </div>
      <button type="button" className="action-cancel" onClick={() => { onDone(false); close(); }}>{t('Hủy')}</button>
    </div>
  );
}

export function SimpleSheet({title, children}: {title: string; children: ReactNode}) {
  const close = useCloseSheet();
  return (
    <>
      <SheetHeader title={title} right={<button type="button" className="icon-btn" aria-label={t('Đóng')} onClick={close}><X size={20} /></button>} />
      <div className="sheet-body">{children}</div>
    </>
  );
}

/** Text field for VND amounts that groups digits while typing. */
export function MoneyInput({value, onChange, placeholder = '0', autoFocus}: {value: number; onChange: (value: number) => void; placeholder?: string; autoFocus?: boolean}) {
  return (
    <span className="money-input">
      <input inputMode="numeric" autoFocus={autoFocus} placeholder={placeholder} value={value ? formatNumber(value) : ''}
        onChange={event => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, 12);
          onChange(digits ? Number(digits) : 0);
        }} />
      <span>{t('đ')}</span>
    </span>
  );
}

export function Toggle({checked, onChange, label}: {checked: boolean; onChange: (value: boolean) => void; label: string}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

/** Small VI | EN switch for screens shown before signing in. */
export function LangToggle() {
  return (
    <div className="lang-toggle" role="group" aria-label="Language">
      {(['vi', 'en'] as const).map(code => (
        <button key={code} type="button" className={lang === code ? 'active' : ''} aria-pressed={lang === code} onClick={() => lang !== code && setLang(code)}>
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
