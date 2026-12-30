import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app/app.css';
import './app/birthday.css';
import App from './app/StocketicsApp.tsx';
import { clearOldCache } from './app/storage';

clearOldCache();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
