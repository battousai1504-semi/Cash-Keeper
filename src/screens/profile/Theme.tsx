import {useState} from 'react';
import {Check, Moon, Smartphone, Sun} from 'lucide-react';
import {ACCENTS, applyTheme, getTheme, type ThemeMode} from '../../lib/theme';
import {t} from '../../i18n';

export function ThemePage() {
  const [theme, setTheme] = useState(getTheme());
  const update = (next: Partial<{mode: ThemeMode; accent: string}>) => {
    applyTheme(next);
    setTheme(getTheme());
  };
  const modes: [ThemeMode, string, React.ReactNode][] = [['dark', t('Tối'), <Moon size={22} />], ['light', t('Sáng'), <Sun size={22} />], ['system', t('Theo máy'), <Smartphone size={22} />]];
  return (
    <div className="stack">
      <div className="theme-modes">
        {modes.map(([mode, label, icon]) => (
          <button key={mode} type="button" className={`theme-mode ${mode} ${theme.mode === mode ? 'selected' : ''}`} onClick={() => update({mode})}>
            <span className="theme-preview">{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <h2 className="group-title">{t('Màu nhấn')}</h2>
      <div className="card accent-grid">
        {Object.entries(ACCENTS).map(([key, accent]) => (
          <button key={key} type="button" className="accent-option" onClick={() => update({accent: key})}>
            <span className="accent-dot" style={{background: accent.dark}}>{theme.accent === key && <Check size={18} />}</span>
            <span>{accent.label}</span>
          </button>
        ))}
      </div>
      <p className="muted small">{t('Giao diện lưu riêng trên từng máy.')}</p>
    </div>
  );
}
