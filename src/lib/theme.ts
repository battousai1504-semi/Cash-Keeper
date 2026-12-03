import {t} from '../i18n';
export type ThemeMode = 'dark' | 'light' | 'system';
export const ACCENTS: Record<string, {label: string; dark: string; light: string}> = {
  blue: {label: t('Xanh dương'), dark: '#2F8BFF', light: '#1677F2'},
  green: {label: t('Xanh lá'), dark: '#30D158', light: '#1FA347'},
  purple: {label: t('Tím'), dark: '#A786FF', light: '#7B4DE8'},
  pink: {label: t('Hồng'), dark: '#FF6FA8', light: '#E0447F'},
  orange: {label: t('Cam'), dark: '#FF9F0A', light: '#E07800'},
  teal: {label: t('Ngọc'), dark: '#40C8E0', light: '#0E9BB5'},
};

export type TextSize = 'normal' | 'large';
export interface Theme {mode: ThemeMode; accent: string; text: TextSize}

export function getTheme(): Theme {
  const mode = (localStorage.getItem('theme-mode') as ThemeMode) || 'dark';
  const accent = localStorage.getItem('theme-accent') || 'blue';
  return {
    mode: ['dark', 'light', 'system'].includes(mode) ? mode : 'dark', accent: ACCENTS[accent] ? accent : 'blue',
    text: localStorage.getItem('theme-text') === 'large' ? 'large' : 'normal',
  };
}

export function applyTheme(next?: Partial<Theme>) {
  if (next?.mode) localStorage.setItem('theme-mode', next.mode);
  if (next?.accent) localStorage.setItem('theme-accent', next.accent);
  if (next?.text) localStorage.setItem('theme-text', next.text);
  const {mode, accent, text} = getTheme();
  document.documentElement.dataset.text = text;
  const dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.setProperty('--accent', ACCENTS[accent][dark ? 'dark' : 'light']);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#F2F2F7');
}

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
