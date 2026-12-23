import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/oxanium/wght.css';
import './styles.css';
import { IN_CLAUDE, boot } from './claude/bridge.js';

boot(() => createRoot(document.getElementById('root')).render(<App />));

if (!IN_CLAUDE && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
