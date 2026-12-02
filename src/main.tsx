import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import {App} from './App';
import {applyTheme} from './lib/theme';
import './styles/app.css';

applyTheme();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// A new version installs in the background and takes over the next time the app is hidden,
// so nobody loses a form they are filling in.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let pending = false;
  const update = registerSW({onNeedRefresh() { pending = true; }});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && pending) void update(true);
  });
}
