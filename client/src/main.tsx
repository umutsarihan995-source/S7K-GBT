import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import './extra.css';
import App from './App';
import { initInstallPrompt } from './pwa';

initInstallPrompt();

// Enables "Add to home screen" (installable PWA) and offline shell on Android.
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
