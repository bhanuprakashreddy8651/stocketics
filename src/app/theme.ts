import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';
const key = 'crm:theme'; const listeners = new Set<() => void>();
let theme: Theme = (() => { try { return localStorage.getItem(key) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; } })();
document.documentElement.dataset.theme = theme;
export function setTheme(next: Theme) { theme = next; document.documentElement.dataset.theme = next; try { localStorage.setItem(key, next); } catch { /* storage is optional */ } listeners.forEach(f => f()); }
export const useTheme = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => theme);
