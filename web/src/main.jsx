/**
 * Entry point: tell Telegram the Mini App is ready, expand it, mount React.
 */

import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { initTelegram } from './lib/tg.js';

import './styles/theme.css';
import './styles/app.css';
import './styles/toolbar.css';
import './styles/menu.css';
import './styles/editor.css';
import './styles/preview.css';

// Render first, then tell Telegram we are ready: ready()/expand() must not
// block the splash-to-editor handoff on slow bridge calls.
createRoot(document.getElementById('root')).render(<App />);
requestAnimationFrame(() => initTelegram());
