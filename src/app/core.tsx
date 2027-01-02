import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../api/supabase';

export type Role = 'super_admin' | 'admin' | 'manager' | 'senior_team_lead' | 'team_lead' | 'employee' | 'finance' | 'research' | 'hr';
export const ROLE_NAMES: Record<Role, string> = {
  super_admin: 'Super admin', admin: 'Admin', manager: 'Manager', senior_team_lead: 'Senior team leader', team_lead: 'Team leader', employee: 'BDE / RM', finance: 'Finance', research: 'Research', hr: 'HR',
};
export interface Me { userId: string; employeeId: string | null; name: string; email: string; role: Role }
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;

/** Senior team leaders have a team leader's screens, for several teams. */
export const leadsTeams = (role: Role) => role === 'team_lead' || role === 'senior_team_lead';

/* Database ------------------------------------------------------------------ */
export function db() { if (!supabase) throw new Error('The CRM is not connected to its database. Contact your administrator.'); return supabase; }
type Failure = { code?: string; message: string } | null;
export function check(error: Failure) {
  if (!error) return;
  if (['PGRST202', 'PGRST205', '42P01', '42703'].includes(error.code ?? '')) throw new Error('This screen needs the latest database update. Ask your administrator to apply it.');
  if (/abort|timeout|fetch/i.test(error.message)) throw new Error('The connection was interrupted. Check your internet and try again.');
  throw new Error(error.message.replace(/^Error: /, ''));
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

/* Reloading: every saved change refreshes whatever is on screen.
   Data given a name is also kept while someone is signed in, so a screen opened before shows at once and then updates itself. */
const CHANGED = 'crm:changed'; const kept = new Map<string, unknown>(); const running = new Map<string, Promise<unknown>>(); let epoch = 0;
export const refresh = () => { epoch++; running.clear(); window.dispatchEvent(new Event(CHANGED)); };
export const forgetData = () => { epoch++; running.clear(); kept.clear(); };
export function useChanged(run: () => void) { useEffect(() => { window.addEventListener(CHANGED, run); return () => window.removeEventListener(CHANGED, run); }, [run]); }
/** Two parts of a screen asking for the same named data share one request. */
function ask<T>(name: string, load: () => Promise<T>): Promise<T> {
  const same = name && running.get(name); if (same) return same as Promise<T>;
  const started = epoch; const job = load(); if (!name) return job;
  running.set(name, job); const done = () => { if (running.get(name) === job) running.delete(name); };
  job.then(data => { done(); if (started === epoch) kept.set(name, data); }, done); return job;
}
export function useData<T>(load: () => Promise<T>, deps: (string | number | boolean | null)[], name = '') {
  const id = JSON.stringify(deps); const full = name && name + id;
  const [state, set] = useState<{ id: string; data?: T; error?: string; loading: boolean }>(() => ({ id: '', loading: true }));
  const latest = useRef(load); const turn = useRef(0);
  useEffect(() => { latest.current = load; });
  const reload = useCallback(() => {
    const mine = ++turn.current;
    ask(full, latest.current).then(data => { if (mine === turn.current) set({ id, data, loading: false }); }, reason => { if (mine === turn.current) set(old => ({ id, data: old.id === id ? old.data : undefined, error: errorText(reason), loading: false })); });
  }, [id, full]);
  useEffect(() => { const turns = turn; reload(); return () => { turns.current++; }; }, [reload]);
  useChanged(reload);
  const now = state.id === id ? state : { data: kept.get(full) as T | undefined, error: undefined, loading: !kept.has(full) };
  return { data: now.data, error: now.error, loading: now.loading, previous: state.data, reload };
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
const readRoute = () => { const path = window.location.hash.replace(/^#\/?/, '').split('?')[0]; try { return decodeURIComponent(path).split('/'); } catch { return [path]; } };
export function useRoute() {
  const [route, set] = useState(readRoute);
  useEffect(() => { const on = () => set(readRoute()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return route;
}

/* Formatting ------------------------------------------------------------------ */
export const DASH = '\u2014';
export const money = (v: number | string | null | undefined) => v == null || v === '' ? (v === undefined ? '\u2026' : DASH) : '\u20B9' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const count = (v: number | null | undefined) => v === undefined ? '\u2026' : Number(v ?? 0).toLocaleString('en-IN');
export const isoDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const parse = (v: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00+05:30' : v);
export const day = (v?: string | null) => { if (!v) return DASH; const d = parse(v); return isNaN(+d) ? v : d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }); };
export const when = (v?: string | null) => { if (!v) return DASH; const d = parse(v); return isNaN(+d) ? v : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** A name fit to show: "asha verma" becomes "Asha Verma", and an email address becomes the part before the @. */
export function personName(saved: string | null | undefined, email = '') {
  const name = (saved || email).trim().replace(/@.*$/, '').replace(/[._]+(?=\S)/g, m => m === '.' ? '. ' : ' ').replace(/\s+/g, ' ');
  return !name ? 'CRM user' : name === name.toLowerCase() ? name.replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase()) : name;
}
export const initials = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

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
  orders: Record<'intake' | 'payment' | 'payment_review' | 'documents' | 'kyc' | 'consent' | 'activation' | 'returned' | 'sales_month', number> & { /** Clients whose first payment is verified. */ won?: number; /** Clients the caller still has to get an answer to the terms from. */ consent_ask?: number; /** Invoices the caller still has to send. */ invoice_send?: number };
  leads: Record<'total' | 'pool' | 'uncalled' | 'overdue' | 'due_today', number>; subscribers: Record<'active' | 'expired' | 'expiring', number>;
  own_due?: number; calls_today: number; requests: number; leave: number; research: number; complaints: number; salaries: number; exits: number; employees: number; expenses?: number; chat?: number; rules?: number; passwords?: number; profiles?: number;
  /** Figures only some roles work from. */
  more?: Partial<Record<'unmarked' | 'uninvited' | 'undated' | 'ready' | 'live' | 'incentives', number>>;
}
export const CountsContext = createContext<DeskCounts | null>(null);
export const useCounts = () => useContext(CountsContext);

/** Opens one lead in the calling desk. */
let waitingLead = ''; export const OPEN_LEAD = 'crm:open-lead';
export const openLead = (id: string) => { waitingLead = id; go('calling'); window.dispatchEvent(new Event(OPEN_LEAD)); };
export const takeOpenLead = () => { const id = waitingLead; waitingLead = ''; return id; };
/** While the call timer runs, popups wait and colleagues see "On a call". */
let onCall = false;
export const setOnCall = (on: boolean) => { onCall = on; };
export const isOnCall = () => onCall;
