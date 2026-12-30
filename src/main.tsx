import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installConsoleApi } from './lib/consoleApi.ts';
import '@fontsource-variable/montserrat';
import '@primer/primitives/dist/css/functional/themes/light.css';
import '@primer/primitives/dist/css/functional/themes/dark.css';
import '@primer/primitives/dist/css/primitives.css';
import './styles/brand.css';
import './styles/motion.css';
import './styles/base.css';
import './styles/app.css';
import './styles/calculator.css';
import './styles/monster.css';
import './styles/statblock.css';
import './styles/extras.css';
import { initKeyboardSafety } from './lib/keyboard.ts';

installConsoleApi();
initKeyboardSafety();

const host = document.getElementById('root');
if (!host) throw new Error('#root missing from index.html');

createRoot(host).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
