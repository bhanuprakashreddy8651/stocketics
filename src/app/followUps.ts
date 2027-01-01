import { useEffect, useRef, useState } from 'react';
import { call, useData } from './core';

export interface FollowUp { id: string; name: string; phone: string; status: string; note: string; due_at: string }
export const useFollowUps = (on = true) => useData(async () => on ? call<FollowUp[]>('my_follow_ups') : [], [on], 'follow-ups');
/** "in 25 min", "in 3 h 10 min" or "12 min late". */
export function untilText(at: string, now = Date.now()) {
  const minutes = Math.round((Date.parse(at) - now) / 60000), n = Math.abs(minutes); if (n < 1) return 'now';
  const text = n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`; return minutes > 0 ? `in ${text}` : `${text} late`;
}
/** A clock that moves, for anything that waits for a time. */
export function useNow(every = 5000) { const [now, set] = useState(() => Date.now()); useEffect(() => { const run = () => set(Date.now()); const t = setInterval(run, every); window.addEventListener('focus', run); return () => { clearInterval(t); window.removeEventListener('focus', run); }; }, [every]); return now; }
export const localTime = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
/** Opens a popup when it has something to say, but never on top of a form or another popup. */
export function useWaiting(waiting: boolean, onOpen: () => void) {
  const [open, setOpen] = useState(false); const latest = useRef({ waiting, open, onOpen }); useEffect(() => { latest.current = { waiting, open, onOpen }; });
  useEffect(() => { const t = setInterval(() => { const now = latest.current; if (!now.waiting) { if (now.open) setOpen(false); } else if (!now.open && !document.querySelector('dialog[open]')) { setOpen(true); now.onOpen(); } }, 1000); return () => clearInterval(t); }, []);
  return open && waiting;
}
export const minutesFromNow = (n: number) => Date.now() + n * 60000;
