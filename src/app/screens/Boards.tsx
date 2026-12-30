import { lazy, Suspense, useState } from 'react';
import { Zap } from 'lucide-react';
import { count, go, isoDay, money, periodRange, ROLE_NAMES, useCounts, useMe, type Range, type Role } from '../core';
import { allowed, SCREENS, type ScreenId } from '../nav';
import { Bars, Card, DataTable, Failed, Kpis, Page, PeriodPicker, Skeleton, type KpiItem } from '../ui';
import { byTeam, sum, useReport, type Person } from './report';

const SalesCharts = lazy(() => import('./SalesCharts'));

const Table = ({ rows, name, people }: { rows: Person[]; name: string; people?: boolean }) => <DataTable<Person> name={name} id={p => p.id} rows={rows} empty="Nobody to show yet" hint="People appear once they have a login and a sales role." sort="sales" filters={people ? [{ key: 'team', label: 'Team', options: [...new Set(rows.map(r => r.team))] }] : undefined}
  columns={[{ key: 'name', label: people ? 'Name' : 'Team', render: p => <><strong>{p.name}</strong>{people && <small>{ROLE_NAMES[p.role as Role]}, {p.team}</small>}</> }, { key: 'calls', label: 'Calls', right: true }, { key: 'interested', label: 'Interested', right: true }, { key: 'orders', label: 'Orders', right: true }, { key: 'paid', label: 'Paid', right: true }, { key: 'rate', label: 'Paid per 100 calls', right: true, value: p => p.calls ? Math.round(p.paid / p.calls * 1000) / 10 : 0 }, { key: 'sales', label: 'Verified sales', right: true, value: p => Number(p.sales), render: p => money(p.sales) }]} />;

export function Performance() {
  const [range, setRange] = useState<Range>(periodRange('This month')); const r = useReport(range); const p = r.data?.people ?? [];
  return <Page title="Performance" lead="Calls, orders and payments verified by Finance in the chosen period." actions={<PeriodPicker value={range} onChange={setRange} />}>{r.error ? <Card><Failed error={r.error} retry={r.reload} /></Card> : !r.data ? <Card><Skeleton lines={6} /></Card> : <>
    <Kpis items={[{ label: 'Calls', value: count(sum(p, 'calls')) }, { label: 'Interested', value: count(sum(p, 'interested')) }, { label: 'Orders', value: count(sum(p, 'orders')) }, { label: 'Paid orders', value: count(sum(p, 'paid')) }, { label: 'Verified sales', value: money(sum(p, 'sales')) }]} />
    {r.data.days.length > 1 && <div className="grid2"><Bars title="Calls by day" data={r.data.days.map(d => ({ day: d.day, value: Number(d.calls) }))} /><Bars title="Verified sales by day" format={money} data={r.data.days.map(d => ({ day: d.day, value: Number(d.sales) }))} /></div>}
    {byTeam(p).length > 1 && <Table name="Teams" rows={byTeam(p)} />}<Table name="People" rows={p} people /></>}</Page>;
}

/** Shortcuts to the screens used most from a dashboard. */
function Quick() {
  const me = useMe(); const ids = (['allocate', 'leads', 'clients', 'onboarding', 'calling', 'leave', 'performance'] as ScreenId[]).filter(i => allowed(me.role).includes(i)).slice(0, 5);
  return <section className="card quick"><div><i><Zap size={20} /></i><div><strong>Quick actions</strong><span className="muted small">Go straight to the work you do most</span></div></div><div className="row">{ids.map((i, n) => { const { label, icon: Icon } = SCREENS[i]; return <button key={i} className={`btn sm ${n ? '' : 'primary'}`} onClick={() => go(i)}><Icon size={14} />{label}</button>; })}</div></section>;
}
/** Where leads and orders are waiting, in the order the work happens. */
function Flow() {
  const c = useCounts(); const me = useMe(); if (!c) return <Card title="Where work is waiting"><Skeleton /></Card>;
  const to = (id: string) => me.role === 'super_admin' ? id : 'clients';
  const rows: [string, number, string, string][] = [['Leads not called yet', c.leads.uncalled, 'Callers', 'leads'], ['Payment details to add', c.orders.payment, 'BDE / RM', to('clients')], ['Payments to verify', c.orders.payment_review, 'Finance', to('payments')], ['PAN cards to collect', c.orders.documents, 'BDE / RM', to('clients')], ['KYC to check', c.orders.kyc, 'Compliance', to('kyc')], ['Consent to record', c.orders.consent, 'Compliance', to('kyc')], ['Ready to activate', c.orders.activation, 'Admin', to('onboarding')]]; const top = Math.max(1, ...rows.map(r => r[1]));
  return <Card title="Where work is waiting" flush><ol className="queue" style={{ maxHeight: 'none' }}>{rows.map(([label, n, who, id]) => <li key={label}><button onClick={() => go(id)}><span className="row" style={{ flexWrap: 'nowrap' }}><span className="grow">{label}<br /><span className="muted small">{who}</span></span><span className="meter" style={{ width: '30%' }}><i style={{ width: `${n / top * 100}%` }} /></span><strong className="num right" style={{ minWidth: 46 }}>{count(n)}</strong></span></button></li>)}</ol></Card>;
}
function Today({ title, lead, kpis }: { title: string; lead: string; kpis: KpiItem[] }) {
  const t = isoDay(); const month = periodRange('This month'); const now = useReport({ from: t, to: t }); const all = useReport(month); const one = useMe().role === 'team_lead'; const p = now.data?.people ?? [];
  return <Page title={title} lead={lead}><Kpis items={kpis} /><Suspense fallback={<Card><Skeleton lines={6} /></Card>}><SalesCharts oneTeam={one} /></Suspense><Quick /><div className="grid2"><Flow />{all.error ? <Card><Failed error={all.error} retry={all.reload} /></Card> : !all.data ? <Card title="Calls this month"><Skeleton /></Card> : <Bars title="Calls this month" data={all.data.days.map(d => ({ day: d.day, value: Number(d.calls) }))} />}</div>
    {now.error ? <Card><Failed error={now.error} retry={now.reload} /></Card> : !now.data ? <Card title="Today"><Skeleton /></Card> : <>{!one && byTeam(p).length > 0 && <><h2 style={{ fontSize: 16 }}>Teams today</h2><Table name="Teams today" rows={byTeam(p)} /></>}<h2 id="callers" style={{ fontSize: 16, scrollMarginTop: 80 }}>Callers today</h2><Table name="Callers today" rows={p} people /></>}</Page>;
}
export function Overview() {
  const c = useCounts();
  return <Today title="Company overview" lead="Sales, clients and anything waiting, across every department." kpis={[{ label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('performance') }, { label: 'Active subscribers', value: count(c?.subscribers.active), hint: `${count(c?.subscribers.expiring)} ending in 30 days`, onClick: () => go('subscribers') }, { label: 'Calls today', value: count(c?.calls_today), onClick: () => document.getElementById('callers')?.scrollIntoView({ behavior: 'smooth' }) }, { label: 'Unassigned leads', value: count(c?.leads.pool), onClick: () => go('allocate') }, { label: 'Open complaints', value: count(c?.complaints), tone: c?.complaints ? 'bad' : undefined, onClick: () => go('complaints') }, { label: 'Leave to decide', value: count(c?.leave), onClick: () => go('leave') }, { label: 'Employees', value: count(c?.employees), onClick: () => go('employees') }]} />;
}
export function FloorBoard() {
  const c = useCounts();
  return <Today title="Floor board" lead="Calls and conversions today, team by team." kpis={[{ label: 'Calls today', value: count(c?.calls_today), onClick: () => document.getElementById('callers')?.scrollIntoView({ behavior: 'smooth' }) }, { label: 'Lead requests', value: count(c?.requests), tone: c?.requests ? 'now' : undefined, hint: 'Approve or decline', onClick: () => go('allocate') }, { label: 'Unassigned pool', value: count(c?.leads.pool), onClick: () => go('allocate') }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => go('leads') }, { label: 'Leave to decide', value: count(c?.leave), tone: c?.leave ? 'now' : undefined, onClick: () => go('leave') }, { label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('performance') }]} />;
}
export function TeamBoard() {
  const c = useCounts();
  return <Today title="Team board" lead="How your callers are doing today." kpis={[{ label: 'Calls today', value: count(c?.calls_today), onClick: () => document.getElementById('callers')?.scrollIntoView({ behavior: 'smooth' }) }, { label: 'Given, not called', value: count(c?.leads.uncalled), onClick: () => go('leads') }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => go('leads') }, { label: 'Orders sent back', value: count(c?.orders.returned), tone: c?.orders.returned ? 'bad' : undefined, onClick: () => go('clients') }, { label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('clients') }]} />;
}
