import { Fragment, useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, CircleCheck, Columns3, Loader2, RefreshCw, Search, TriangleAlert, X, Lock } from 'lucide-react';
import { onForm, plain, type FieldSpec, type FormSpec, type Values } from './forms';
import { ScreenContext, SCREENS } from './nav';
import { count, day, errorText, isoDay, onToast, periodRange, PERIODS, refresh, toast, useData, type Period, type Range, type Toast, initials } from './core';

export const Badge = ({ children, tone = '' }: { children: ReactNode; tone?: Tone }) => <span className={`badge ${tone}`}>{children}</span>;
export type Tone = '' | 'ok' | 'warn' | 'bad' | 'info';
const TONES: Record<string, Tone> = {
  New: 'info', 'Not reachable': 'warn', 'Call back': 'warn', Interested: 'info', 'Follow-up': 'info', 'Payment pending': 'warn', Converted: 'ok', 'Not interested': '', Invalid: '', 'Do not call': 'bad',
  Pending: 'warn', Verified: 'ok', Rejected: 'bad', Active: 'ok', Expired: 'bad', 'Not active': '', 'Not sent': '', Sent: 'info', 'To check': 'warn', Consented: 'ok', Approved: 'ok', Closed: '', Declined: 'bad',
  Open: 'bad', 'In progress': 'warn', Resolved: 'info', Draft: '', 'With Finance': 'warn', Paid: 'ok', Present: 'ok', Absent: 'bad', 'Half day': 'warn', 'On leave': 'info', Inactive: '', Probation: 'info', Remote: 'ok', Passed: 'ok', Failed: 'bad',
};
export const Status = ({ value }: { value?: string | null }) => value ? <Badge tone={TONES[value] ?? ''}>{value}</Badge> : <span className="muted">{'\u2014'}</span>;
/** Every screen's heading: the same icon and name as its line in the menu. */
export function PageHead({ lead, actions, title = '' }: { lead?: string; actions?: ReactNode; title?: string }) {
  const id = useContext(ScreenContext); const { label, icon: Icon } = id ? SCREENS[id] : { label: title, icon: null };
  return <header className="page-head">{Icon && <i aria-hidden="true"><Icon size={22} /></i>}<div className="page-name"><h1>{label}</h1>{lead && <p>{lead}</p>}</div>{actions && <div className="row">{actions}</div>}</header>;
}
/** `head` replaces the usual heading, as the dashboards do. */
export const Page = ({ title, lead, actions, head, children }: { title: string; lead?: string; actions?: ReactNode; head?: ReactNode; children: ReactNode }) => <div className="page">{head ?? <PageHead title={title} lead={lead} actions={actions} />}{children}</div>;
export const Card = ({ title, actions, children, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean }) =>
  <section className="card">{title && <header><h2>{title}</h2>{actions && <div className="row">{actions}</div>}</header>}{flush ? children : <div className="body">{children}</div>}</section>;
export const Note = ({ tone = '', children }: { tone?: '' | 'ok' | 'warn' | 'bad'; children: ReactNode }) => <div className={`note ${tone}`} role={tone === 'bad' ? 'alert' : undefined}><div>{children}</div></div>;
/** How something moves from one person to the next, numbered so it needs no explaining. */
export const Flow = ({ steps }: { steps: { title: string; text: string }[] }) => <ol className="flow">{steps.map((s, i) => <li key={s.title}><b className="num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</b><span><strong>{s.title}</strong><small>{s.text}</small></span></li>)}</ol>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><strong>{title}</strong>{children && <span>{children}</span>}</div>;
export const Facts = ({ items }: { items: [string, ReactNode][] }) => <dl className="facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || v === 0 ? v : '\u2014'}</dd></div>)}</dl>;
export const Skeleton = ({ lines = 4 }: { lines?: number }) => <div className="stack" aria-busy="true" aria-label="Loading">{Array.from({ length: lines }, (_, i) => <span key={i} className="sk" style={{ width: `${90 - i * 12}%` }} />)}</div>;
export const Failed = ({ error, retry }: { error: string; retry: () => void }) => <div className="empty" role="alert"><strong>This could not be loaded</strong><span>{error}</span><button className="btn" onClick={retry}><RefreshCw size={15} /> Try again</button></div>;

export interface KpiItem { label: string; value: ReactNode; hint?: string; tone?: 'warn' | 'bad' | 'now'; on?: boolean; onClick?: () => void }
/** Figures at the top of a screen: coloured cards on a dashboard, one slim row everywhere else. */
export const Kpis = ({ items, cards }: { items: KpiItem[]; cards?: boolean }) => <div className={cards ? 'kpis' : 'stats'}>{items.map(k => {
  const look = `${cards ? 'kpi' : 'stat'} ${k.tone ?? ''}`; const inner = <><span>{k.label}</span><strong className={`num ${String(k.value).length > 10 ? 'is-long' : ''}`}>{k.value}</strong>{k.hint && <small>{k.hint}</small>}{cards && k.onClick && <ArrowUpRight className="kpi-go" size={14} aria-hidden />}</>;
  return k.onClick ? <button key={k.label} className={look} aria-pressed={k.on} onClick={k.onClick}>{inner}</button> : <div key={k.label} className={look}>{inner}</div>; })}</div>;

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[] }) {
  return <div className="tabs" role="tablist">{items.map(t => <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>{t.label}{t.count != null && <b className="num">{count(t.count)}</b>}</button>)}</div>;
}

/* Charts: a single series per chart, with the value under the pointer or focus shown above it. */
export function Bars({ title, data, format = count }: { title: string; data: { day: string; value: number }[]; format?: (n: number) => string }) {
  const [at, setAt] = useState<number | null>(null); const top = Math.max(1, ...data.map(d => d.value)); const total = data.reduce((n, d) => n + d.value, 0); const now = at == null ? null : data[at];
  if (!total) return <Card title={title}><Empty title="Nothing to show yet">Bars appear here as each day is recorded.</Empty></Card>;
  return <Card title={title}><p className="chart-now">{now ? <><strong className="num">{format(now.value)}</strong> on {day(now.day)}</> : <><strong className="num">{format(total)}</strong> in total</>}</p>
    <div className="chart" onMouseLeave={() => setAt(null)}><span className="chart-top num" aria-hidden="true">{format(top)}</span>{data.map((d, i) => <button key={d.day} type="button" aria-label={`${day(d.day)}: ${format(d.value)}`} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}><i style={{ height: `${d.value / top * 100}%` }} /></button>)}</div>
    {data.length > 0 && <div className="chart-x"><span>{day(data[0].day)}</span>{data.length > 1 && <span>{day(data[data.length - 1].day)}</span>}</div>}</Card>;
}
export function PeriodPicker({ value, onChange, initial = 'This month' }: { value: Range; onChange: (r: Range) => void; initial?: Period }) {
  const [period, setPeriod] = useState<Period>(initial);
  return <div className="row"><label><span className="sr">Period</span><select className="input" value={period} onChange={e => { const p = e.target.value as Period; setPeriod(p); if (p !== 'Custom') onChange(periodRange(p)); }}>{PERIODS.map(p => <option key={p}>{p}</option>)}</select></label>
    {period === 'Custom' && <><input className="input" aria-label="From" type="date" style={{ width: 'auto' }} value={value.from} max={value.to} onChange={e => e.target.value && onChange({ ...value, from: e.target.value })} /><input className="input" aria-label="To" type="date" style={{ width: 'auto' }} value={value.to} min={value.from} onChange={e => e.target.value && onChange({ ...value, to: e.target.value })} /></>}</div>;
}

/** Someone's initials on the CRM's own blue. */
export function Avatar({ name, size = 36, online }: { name: string; size?: number; online?: boolean }) {
  return <span className={`avatar ${online ? 'online' : ''}`} style={{ width: size, height: size, fontSize: Math.round(size * .36) }} aria-hidden="true">{initials(name)}</span>;
}
/* Dialogs ---------------------------------------------------------------------- */
export function Dialog({ kind = 'modal', title, lead, onClose, children, wide, firm }: { kind?: 'modal' | 'drawer' | 'confirm' | 'wish'; title: ReactNode; lead?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; /** A click beside it does not close it. */ firm?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={typeof title === 'string' ? title : undefined} className={`${kind} ${wide ? 'wide' : ''}`} onCancel={e => { if (e.target === e.currentTarget) { e.preventDefault(); onClose(); } }} onMouseDown={e => { if (!firm && kind !== 'modal' && e.target === e.currentTarget) onClose(); }}>
    {['confirm', 'wish'].includes(kind) ? children : <><div className="dlg-head"><div className="grow"><h2>{title}</h2>{lead && <p>{lead}</p>}</div><button className="btn ghost icon" aria-label="Close" onClick={onClose}><X size={18} /></button></div>{children}</>}</dialog>;
}
export function Fields({ specs, values, set }: { specs: FieldSpec[]; values: Values; set: (v: Values) => void }) {
  return <div className="fields">{specs.filter(f => !f.show || f.show(values)).map(f => {
    const change = (value: any) => set({ ...values, [f.name]: value, ...(f.clears ? { [f.clears]: '' } : {}) }); const help = f.helpFor?.(values) ?? f.help; const wide = f.wide || ['textarea', 'languages', 'amounts', 'checkbox'].includes(f.type ?? '') || specs.length === 1;
    if (f.type === 'checkbox') return <label key={f.name} className="check wide"><input type="checkbox" checked={!!values[f.name]} required={f.required} onChange={e => change(e.target.checked)} /><span>{f.label}</span></label>;
    if (f.type === 'languages') { const now: string[] = values[f.name] ?? []; return <fieldset key={f.name} className="field wide"><span>{f.label}{f.required && <em aria-hidden> *</em>}</span><div className="chips">{(f.optionsFor?.(values).map(o => o.value) ?? [...new Set([...f.options!, ...now])]).map(o => { const v = o as string, on = now.includes(v); return <button type="button" key={v} className="chip" aria-pressed={on} onClick={() => change(on ? now.filter(x => x !== v) : [...now, v])}>{v}</button>; })}</div>{help && <small>{help}</small>}</fieldset>; }
    if (f.type === 'amounts') { const now: Record<string, string> = values[f.name] ?? {}; const chosen = (f.options as string[]).filter(o => o in now); const total = chosen.reduce((n, o) => n + (Number(now[o]) || 0), 0);
      return <fieldset key={f.name} className="field wide"><span>{f.label}{f.required && <em aria-hidden> *</em>}</span><div className="chips">{(f.options as string[]).map(o => <button type="button" key={o} className="chip" aria-pressed={o in now} onClick={() => { const { [o]: had, ...rest } = now; change(had === undefined ? { ...now, [o]: '' } : rest); }}>{o}</button>)}</div>
        {chosen.length > 0 ? <ul className="amounts">{chosen.map(o => <li key={o}><label><strong>{o}</strong><small>{f.hint?.(o)}</small><input className="input num" type="number" inputMode="numeric" required min={f.min} max={f.max} step="1" placeholder="0" aria-label={`How many ${o} leads`} value={now[o]} onChange={e => change({ ...now, [o]: e.target.value })} /></label></li>)}<li className="total"><strong>Total</strong><b className="num">{count(total)}</b></li></ul> : <small>{help}</small>}</fieldset>; }
    const common = { className: 'input', value: values[f.name] ?? '', required: f.required, onChange: (e: { target: { value: string } }) => change(e.target.value) };
    return <label key={f.name} className={`field ${wide ? 'wide' : ''}`}><span>{f.label}{f.required && <em aria-hidden> *</em>}</span>
      {f.type === 'select' ? <select {...common}><option value="">Choose</option>{(f.optionsFor?.(values) ?? f.options!).map(o => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}</select>
        : f.type === 'textarea' ? <textarea {...common} placeholder={f.placeholder} /> : <input {...common} type={f.type ?? 'text'} min={f.min} max={f.max} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} placeholder={f.placeholder} />}
      {help && <small>{help}</small>}</label>; })}</div>;
}
function FormDialog({ spec, onClose }: { spec: FormSpec; onClose: () => void }) {
  const [values, set] = useState<Values>(() => Object.fromEntries(spec.fields.map(f => [f.name, f.value ?? (f.type === 'languages' ? [] : f.type === 'amounts' ? {} : f.type === 'checkbox' ? false : '')])));
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); if (busy) return;
    const missing = spec.fields.find(f => ['languages', 'amounts'].includes(f.type ?? '') && f.required && (!f.show || f.show(values)) && !Object.keys(values[f.name] ?? {}).length); if (missing) { setError('Choose at least one language.'); return; }
    setBusy(true); setError('');
    try { const result = await spec.save(values); onClose(); if (spec.done) toast(typeof spec.done === 'string' ? spec.done : spec.done(result)); refresh(); spec.after?.(result); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  // With nothing to fill in, the question itself is the content.
  if (!spec.fields.length) return <Dialog kind="confirm" title={spec.title} onClose={() => !busy && onClose()}><form onSubmit={submit}>
    <div className="confirm-head"><div className={`confirm-icon ${spec.danger ? 'bad' : ''}`}>{spec.icon ?? (spec.danger ? <TriangleAlert size={18} /> : <CircleCheck size={18} />)}</div><div className="grow"><h2>{spec.title}</h2>{spec.subtitle && <p>{spec.subtitle}</p>}</div><button type="button" className="btn sm" aria-label="Close" disabled={busy} onClick={onClose}><X size={15} /></button></div>
    <div className="confirm-body">{error && <Note tone="bad">{error}</Note>}{spec.lead && <div>{spec.lead}</div>}<div className="confirm-foot"><button type="button" className="btn sm" autoFocus disabled={busy} onClick={onClose}>{spec.cancel ?? 'Cancel'}</button><button className={`btn sm ${spec.danger ? 'solid-bad' : 'primary'}`} disabled={busy}>{busy && <Loader2 size={14} className="spin" />}{spec.submit}</button></div></div></form></Dialog>;
  return <Dialog title={spec.title} lead={spec.lead} onClose={() => !busy && onClose()} wide={spec.wide}><form className="dlg-form" onSubmit={submit}><div className="dlg-body">{error && <Note tone="bad">{error}</Note>}{spec.fields.length > 0 && <Fields specs={spec.fields} values={values} set={set} />}</div>
    <div className="dlg-foot"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className={`btn ${spec.danger ? 'danger' : 'primary'}`} disabled={busy}>{busy && <Loader2 size={15} className="spin" />}{spec.submit}</button></div></form></Dialog>;
}
export function Host() {
  const [form, setForm] = useState<{ key: number; spec: FormSpec } | null>(null); const [toasts, setToasts] = useState<Toast[]>([]); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { onForm(spec => setForm({ key: Date.now(), spec })); onToast(t => { setToasts(all => [...all.slice(-3), t]); setTimeout(() => setToasts(all => all.filter(x => x.id !== t.id)), t.bad || t.action ? 9000 : 4500); }); }, []);
  // Reopening moves the messages above any dialog that is open.
  useEffect(() => { const el = box.current; if (!el) return; if (el.matches(':popover-open')) el.hidePopover(); if (toasts.length) el.showPopover(); }, [toasts]);
  return <>{form && <FormDialog key={form.key} spec={form.spec} onClose={() => setForm(null)} />}<div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">{toasts.map(t => <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}><span>{t.text}</span>{t.action && <button onClick={() => { t.action!.run(); setToasts(all => all.filter(x => x.id !== t.id)); }}>{t.action.label}</button>}</div>)}</div></>;
}

/* Table ------------------------------------------------------------------------ */
export interface Column<T> { key: string; label: string; render?: (row: T) => ReactNode; value?: (row: T) => unknown; sort?: string | false; right?: boolean; /** Shown under the row, or from the columns button. */ hidden?: boolean; /** The last to go when the screen is narrow. */ keep?: boolean }
interface Filter<T> { key: string; label: string; options: (string | { value: string; label: string })[]; match?: (row: T, value: string) => boolean }
export interface Query { search: string; filters: Record<string, string>; from: string; to: string; sort: string; desc: boolean; page: number; size: number }
interface TableProps<T> {
  name: string; columns: Column<T>[]; id: (row: T) => string; rows?: T[]; loading?: boolean; error?: string; retry?: () => void; load?: (q: Query) => Promise<{ rows: T[]; total: number }>;
  search?: string; filters?: Filter<T>[]; date?: (row: T) => string | null | undefined; dates?: boolean; actions?: (row: T) => ReactNode; onRow?: (row: T) => void; bulk?: (rows: T[], clear: () => void) => ReactNode; empty: string; hint?: string; sort?: string; desc?: boolean;
  /** Figures above the table. A figure can call show() to filter the table to what it counts. */
  /** Filters already chosen when the table opens. */
  start?: Record<string, string>;
  /** Rows only: no search, filters or pages. */
  simple?: boolean;
  kpis?: (show: (filters: Record<string, string>) => void) => KpiItem[];
}
const valueOf = <T,>(c: Column<T>, row: T) => c.value ? c.value(row) : (row as Values)[c.key];
const ALWAYS = ['status', 'crm_status', 'stage', 'state', 'result', 'problem', 'today', 'mark'];
/** Folds the least important columns, one at a time, until the table fits its box. Nothing is cut off or needs scrolling sideways. */
function useFit<T>(cols: Column<T>[], shape: string) {
  const [wrap, setWrap] = useState<HTMLElement | null>(null); const [width, setWidth] = useState(0); const [fold, setFold] = useState(0); const [seen, setSeen] = useState('');
  // A page scrollbar coming or going is not a new size, or the table would fold and unfold for ever.
  useEffect(() => { if (!wrap) return; const o = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); setWidth(old => w < old || w > old + 20 ? w : old); }); o.observe(wrap); return () => o.disconnect(); }, [wrap]);
  const now = `${width}|${cols.map(c => c.key)}|${shape}`; if (now !== seen) { setSeen(now); setFold(0); }
  const vital = (c: Column<T>) => c.keep || ALWAYS.includes(c.key); const rest = cols.slice(1); const order = [...rest.filter(vital), ...rest.filter(c => !vital(c))].reverse();
  // Runs after every draw on purpose: each pass folds one column more, and it stops as soon as the table fits.
  // oxlint-disable-next-line react/set-state-in-effect, react-hooks/exhaustive-deps
  useLayoutEffect(() => { const table = wrap?.firstElementChild as HTMLElement | null; if (wrap && table && table.offsetWidth > wrap.clientWidth + 1 && fold < order.length) setFold(fold + 1); });
  const gone = new Set(order.slice(0, fold)); return { setWrap, shown: cols.filter(c => !gone.has(c)), tight: fold > 0 && fold >= rest.filter(c => !vital(c)).length };
}
export function DataTable<T>(p: TableProps<T>) {
  const remote = !!p.load;
  const [q, setQ] = useState<Query>({ search: '', filters: p.start ?? {}, from: '', to: '', sort: p.sort ?? '', desc: p.desc ?? true, page: 0, size: 25 });
  const [typed, setTyped] = useState(''); const [hidden, setHidden] = useState(() => new Set(p.columns.filter(c => c.hidden).map(c => c.key))); const [pick, setPick] = useState(false); const [chosen, setChosen] = useState<Map<string, T>>(new Map());
  const patch = (v: Partial<Query>) => { setQ(old => ({ ...old, page: 0, ...v })); setChosen(new Map()); };
  const searched = q.search; const [box, setBox] = useState<HTMLElement | null>(null);
  useEffect(() => { if (typed === searched) return; const t = setTimeout(() => { setQ(old => ({ ...old, page: 0, search: typed })); setChosen(new Map()); }, remote ? 350 : 120); return () => clearTimeout(t); }, [typed, searched, remote]);
  const show = (filters: Record<string, string>) => { setTyped(''); patch({ search: '', from: '', to: '', filters }); box?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const fetched = useData(async () => p.load ? p.load(q) : null, [remote ? JSON.stringify(q) : '']);
  const matched = (() => { if (remote) return []; const words = q.search.trim().toLowerCase();
    let rows = (p.rows ?? []).filter(row => (!words || p.columns.some(c => String(plain(valueOf(c, row))).toLowerCase().includes(words))) && (p.filters ?? []).every(f => !q.filters[f.key] || (f.match ? f.match(row, q.filters[f.key]) : String((row as Values)[f.key]) === q.filters[f.key]))
      && (!p.date || ((!q.from || isoDay(new Date(p.date(row) ?? 0)) >= q.from) && (!q.to || isoDay(new Date(p.date(row) ?? 0)) <= q.to))));
    const by = p.columns.find(c => c.key === q.sort);
    if (by) rows = [...rows].sort((a, b) => { const x = plain(valueOf(by, a)), y = plain(valueOf(by, b)); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * (q.desc ? -1 : 1); });
    return rows; })();
  const total = remote ? (fetched.data ?? fetched.previous)?.total ?? 0 : matched.length; const pages = Math.max(1, Math.ceil(total / q.size)); const page = Math.min(q.page, pages - 1);
  const rows = remote ? (fetched.data ?? fetched.previous)?.rows ?? [] : matched.slice(page * q.size, (page + 1) * q.size);
  const loading = remote ? fetched.loading : p.loading; const error = remote ? fetched.error : p.error; const { setWrap, shown: cols, tight } = useFit(p.columns.filter(c => !hidden.has(c.key)), `${loading}|${rows.map(p.id)}`); const rest = p.columns.filter(c => !cols.includes(c)); const [opened, setOpened] = useState<Set<string>>(new Set());
  const show1 = (c: Column<T>, row: T) => { const v = c.render ? c.render(row) : plain(valueOf(c, row)) as ReactNode; return v === '' || v == null ? '\u2014' : v; }; const tail = !!p.actions || rest.length > 0; const filtered = !!(q.search || q.from || q.to || Object.values(q.filters).some(Boolean));
  const span = cols.length + (p.bulk ? 1 : 0) + (tail ? 1 : 0);
  return <>{p.kpis && <Kpis items={p.kpis(show)} />}<section ref={setBox} className={p.simple ? 'data' : 'card data'} aria-label={p.name}>
    {!p.simple && <div className="tools"><label className="find"><Search size={16} /><span className="sr">Search</span><input className="input" type="search" placeholder={p.search ?? 'Search'} value={typed} onChange={e => setTyped(e.target.value)} /></label>
      {p.filters?.map(f => <label key={f.key}><span className="sr">{f.label}</span><select className="input" value={q.filters[f.key] ?? ''} onChange={e => patch({ filters: { ...q.filters, [f.key]: e.target.value } })}><option value="">{f.label}: all</option>{f.options.map(o => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>)}
      {(p.date || p.dates) && <><input className="input" type="date" aria-label="From date" value={q.from} max={q.to || undefined} onChange={e => patch({ from: e.target.value })} /><input className="input" type="date" aria-label="To date" value={q.to} min={q.from || undefined} onChange={e => patch({ to: e.target.value })} /></>}
      {filtered && <button className="btn ghost" onClick={() => { setTyped(''); patch({ search: '', filters: {}, from: '', to: '' }); }}>Clear</button>}
      <div className="end"><div className="pop"><button className="btn icon" aria-label="Choose columns" title="Choose columns" aria-expanded={pick} onClick={() => setPick(!pick)}><Columns3 size={16} /></button>{pick && <div className="pop-panel" style={{ width: 220 }} onKeyDown={e => e.key === 'Escape' && setPick(false)}><h3>Columns</h3>{p.columns.map((c, i) => <label key={c.key} className="check" style={{ padding: '6px 10px' }}><input type="checkbox" checked={!hidden.has(c.key)} disabled={i === 0} onChange={() => setHidden(old => { const n = new Set(old); if (!n.delete(c.key)) n.add(c.key); return n; })} />{c.label}</label>)}<button className="btn sm" style={{ margin: '6px 10px' }} onClick={() => setPick(false)}>Done</button></div>}</div></div></div>}
    {p.bulk && chosen.size > 0 && <div className="tools bulk"><strong>{chosen.size} selected</strong>{p.bulk([...chosen.values()], () => setChosen(new Map()))}<button className="btn ghost" onClick={() => setChosen(new Map())}>Clear selection</button></div>}
    {error ? <Failed error={error} retry={remote ? fetched.reload : p.retry ?? refresh} /> : !loading && !rows.length ? <Empty title={filtered ? 'Nothing matches these filters' : p.empty}>{filtered ? 'Change or clear the filters to see more.' : p.hint}</Empty> : <div className="table-wrap" ref={setWrap}><table aria-busy={!!loading} className={tight ? 'is-tight' : undefined}>
      <thead><tr>{p.bulk && <th style={{ width: 40 }}><input type="checkbox" aria-label="Select this page" checked={rows.length > 0 && rows.every(r => chosen.has(p.id(r)))} onChange={e => setChosen(old => { const n = new Map(old); rows.forEach(r => e.target.checked ? n.set(p.id(r), r) : n.delete(p.id(r))); return n; })} /></th>}
        {cols.map(c => { const key = remote ? c.sort : c.key; const on = !!key && q.sort === key; return <th key={c.key} className={c.right ? 'right' : ''} aria-sort={on ? (q.desc ? 'descending' : 'ascending') : undefined}>{c.sort === false || (remote && !c.sort) ? c.label : <button onClick={() => patch({ sort: key as string, desc: on ? !q.desc : false })}>{c.label}{on && (q.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}</button>}</th>; })}{tail && <th><span className="sr">Actions</span></th>}</tr></thead>
      <tbody>{loading && !rows.length ? Array.from({ length: 6 }, (_, i) => <tr key={i}>{Array.from({ length: span }, (_, j) => <td key={j}><span className="sk" style={{ width: j ? 70 : 130 }} /></td>)}</tr>) : rows.map(row => { const key = p.id(row); const more = rest.length > 0 && opened.has(key); return <Fragment key={key}><tr className={`${more ? 'is-open' : ''} ${p.onRow ? 'click' : ''}`} onClick={e => { if (p.onRow && !(e.target as HTMLElement).closest('button,a,input,select')) p.onRow(row); }}>
        {p.bulk && <td className="act"><input type="checkbox" aria-label="Select row" checked={chosen.has(key)} onChange={() => setChosen(old => { const n = new Map(old); if (!n.delete(key)) n.set(key, row); return n; })} /></td>}
        {cols.map((c, i) => { const raw = show1(c, row); const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : ''; const body = text.length > 22 ? <span className="txt">{text}</span> : raw; return <td key={c.key} data-label={c.label} className={`${i ? '' : 'first'} ${c.right ? 'right num' : ''} ${text && text.length <= 22 ? 'short' : ''}`}>{i === 0 && p.onRow ? <button style={{ textAlign: 'left' }} onClick={() => p.onRow!(row)}>{body}</button> : body}</td>; })}{tail && <td className="act"><div className="row">{p.actions?.(row)}{rest.length > 0 && <button className="btn icon sm more" aria-expanded={more} aria-label={more ? 'Hide details' : 'Show all details'} title={more ? 'Hide details' : 'Show all details'} onClick={() => setOpened(old => { const n = new Set(old); if (!n.delete(key)) n.add(key); return n; })}><ChevronDown size={15} /></button>}</div></td>}</tr>
        {more && <tr className="extra"><td colSpan={span}><dl>{rest.map(c => <div key={c.key}><dt>{c.label}</dt><dd>{show1(c, row)}</dd></div>)}</dl></td></tr>}</Fragment>; })}</tbody></table></div>}
    {!p.simple && !error && total > 0 && <div className="pager"><span className="num">{count(page * q.size + 1)}{'\u2013'}{count(Math.min(total, (page + 1) * q.size))} of {count(total)}</span><label className="row" style={{ margin: 0 }}>Rows<select className="input" value={q.size} onChange={e => patch({ size: Number(e.target.value) })}>{[25, 50, 100].map(n => <option key={n}>{n}</option>)}</select></label>
      <div className="row"><button className="btn sm" disabled={!page} onClick={() => setQ({ ...q, page: page - 1 })}>Previous</button><button className="btn sm" disabled={page + 1 >= pages} onClick={() => setQ({ ...q, page: page + 1 })}>Next</button></div></div>}
  </section></>;
}

/** A client's mobile number, or a lock where the database keeps it back. */
export const Phoned = ({ value }: { value: string | null }) => value === 'Number hidden' ? <span className="kept" title="Only Super admin sees client numbers. The caller opens them on the calling desk."><Lock size={11} aria-hidden="true" />Number hidden</span> : <span className="num">{value}</span>;
