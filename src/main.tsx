import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installConsoleApi } from './lib/consoleApi.ts';
import './styles.css';

installConsoleApi();

/* A deploy renames the chunks fetched on demand, such as the catalogues, so a
   tab opened before it asks for files that are gone and the import fails for
   good. A reload picks up the new names. A chunk that is missing after the
   reload too would reload forever, so a tab does this at most once in ten
   seconds. */
window.addEventListener('vite:preloadError', () => {
  /* Offline, a reload swaps the app for the browser's offline page. */
  if (!navigator.onLine) return;
  const last = Number(sessionStorage.getItem('cr-calc-chunk-reload'));
  if (Date.now() - last < 10_000) return;
  sessionStorage.setItem('cr-calc-chunk-reload', String(Date.now()));
  location.reload();
});

const host = document.getElementById('root');
if (!host) throw new Error('#root missing from index.html');

createRoot(host).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
