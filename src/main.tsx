import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register PWA service worker for offline support & home screen launch
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
