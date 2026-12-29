import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../api/supabase';

export type Role = 'super_admin' | 'admin' | 'manager' | 'team_lead' | 'employee' | 'finance' | 'compliance' | 'research' | 'hr';
export const ROLE_NAMES: Record<Role, string> = {
  super_admin: 'Super admin', admin: 'Admin', manager: 'Manager', team_lead: 'Team leader', employee: 'BDE / RM', finance: 'Finance', compliance: 'Compliance', research: 'Research', hr: 'HR',
};
export interface Me { userId: string; employeeId: string | null; name: string; email: string; role: Role }
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

/* Database ------------------------------------------------------------------ */
export function db() { if (!supabase) throw new Error('The CRM is not connected to its database. Contact your administrator.'); return supabase; }
type Failure = { code?: string; message: string } | null;
export function check(error: Failure) {
  if (!error) return;
  if (['PGRST202', 'PGRST205', '42P01', '42703'].includes(error.code ?? '')) throw new Error('This screen needs the latest database update. Ask your administrator to apply it.');
  if (/abort|timeout|fetch/i.test(error.message)) throw new Error('The connection was interrupted. Check your internet and try again.');
  throw new Error(error.message);
}
export async function call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> { const { data, error } = await db().rpc(name, args); check(error); return data as T; }
/** Reads every row of a list function or table, 1,000 at a time. */
export async function readAll<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: Failure }>, limit = 20000): Promise<T[]> {
  const rows: T[] = [];
  for (let at = 0; at < limit; at += 1000) { const { data, error } = await query(at, at + 999); check(error); const part = (data ?? []) as T[]; rows.push(...part); if (part.length < 1000) break; }
  return rows;
}
export const list = <T,>(fn: string, order = 'updated_at') => readAll<T>((a, b) => db().rpc(fn).order(order, { ascending: false }).range(a, b));
export const table = <T,>(name: string, order: string, columns = '*') => readAll<T>((a, b) => db().from(name).select(columns).order(order, { ascending: false }).range(a, b));

/* Reloading: every saved change refreshes whatever is on screen. */
const CHANGED = 'crm:changed';
export const refresh = () => window.dispatchEvent(new Event(CHANGED));
export function useChanged(run: () => void) { useEffect(() => { window.addEventListener(CHANGED, run); return () => window.removeEventListener(CHANGED, run); }, [run]); }
export function useData<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const turn = useRef(0);
  // The caller lists what the loader depends on.
  const loader = useCallback(load, deps);
  const reload = useCallback(() => {
    const mine = ++turn.current;
    loader().then(data => { if (mine === turn.current) set({ data, loading: false }); }, reason => { if (mine === turn.current) set(old => ({ data: old.data, error: errorText(reason), loading: false })); });
  }, [loader]);
  useEffect(() => { set({ loading: true }); reload(); return () => { turn.current++; }; }, [reload]);
  useChanged(reload);
  return { ...state, reload };
}
export const errorText = (reason: unknown) => reason instanceof Error ? reason.message : 'Something went wrong. Try again.';

/* Toasts -------------------------------------------------------------------- */
export interface Toast { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } }
let toastId = 0; let toastSink: (t: Toast) => void = () => {};
export const onToast = (sink: typeof toastSink) => { toastSink = sink; };
export const toast = (text: string, options: Omit<Toast, 'id' | 'text'> = {}) => toastSink({ id: ++toastId, text, ...options });

/** Runs a change, reports the result and refreshes the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const act = useCallback(async (work: () => Promise<unknown>, done?: string | ((result: any) => string)) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true);
    try { const result = await work(); if (done) toast(typeof done === 'string' ? done : done(result)); refresh(); return true; }
    catch (reason) { toast(errorText(reason), { bad: true }); return false; }
    finally { lock.current = false; setBusy(false); }
  }, []);
  return { act, busy };
}

/* Navigation: the address after # names the screen, so links and Back work. */
export const go = (path: string) => { window.location.hash = '/' + path; };
export function useRoute() {
  const read = () => decodeURIComponent(window.location.hash.replace(/^#\/?/, '').split('?')[0]).split('/');
  const [route, set] = useState(read);
  useEffect(() => { const on = () => set(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return route;
}

/* Formatting ------------------------------------------------------------------ */
export const DASH = '\u2014';
export const money = (v: number | string | null | undefined) => v == null || v === '' ? DASH : '\u20B9' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const count = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('en-IN');
export const isoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const parse = (v: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00+05:30' : v);
export const day = (v?: string | null) => { if (!v) return DASH; const d = parse(v); return isNaN(+d) ? v : d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }); };
export const when = (v?: string | null) => { if (!v) return DASH; const d = parse(v); return isNaN(+d) ? v : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

export type Range = { from: string; to: string };
export const PERIODS = ['Today', 'Yesterday', 'This week', 'This month', 'Previous month', 'Custom'] as const;
export type Period = typeof PERIODS[number];
export function periodRange(p: Period): Range {
  const t = isoDay(), weekday = (new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7, first = t.slice(0, 8) + '01';
  if (p === 'Yesterday') return { from: addDays(t, -1), to: addDays(t, -1) };
  if (p === 'This week') return { from: addDays(t, -weekday), to: t };
  if (p === 'This month') return { from: first, to: t };
  if (p === 'Previous month') { const end = addDays(first, -1); return { from: end.slice(0, 8) + '01', to: end }; }
  return { from: t, to: t };
}

export interface DeskCounts {
  orders: Record<'intake' | 'payment' | 'payment_review' | 'documents' | 'kyc' | 'consent' | 'activation' | 'returned' | 'sales_month', number>;
  leads: Record<'total' | 'pool' | 'uncalled' | 'overdue' | 'due_today', number>; subscribers: Record<'active' | 'expired' | 'expiring', number>;
  calls_today: number; requests: number; leave: number; research: number; complaints: number; salaries: number; exits: number; employees: number;
}
export const CountsContext = createContext<DeskCounts | null>(null);
export const useCounts = () => useContext(CountsContext);

/** Opens one lead in the calling desk. */
let waitingLead = '';
export const openLead = (id: string) => { waitingLead = id; go('calling'); };
export const takeOpenLead = () => { const id = waitingLead; waitingLead = ''; return id; };
