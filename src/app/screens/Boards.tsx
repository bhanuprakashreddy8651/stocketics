import { lazy, Suspense, useState, type ReactNode } from 'react';
import { count, go, money, periodRange, ROLE_NAMES, useCounts, useMe, type Range, type Role } from '../core';
import { allowed, SEES_MARKET, type ScreenId } from '../nav';
import { Bars, Card, DataTable, Failed, Kpis, Page, PeriodPicker, Skeleton, type KpiItem } from '../ui';
import { useNow } from '../followUps';
import { tradingHours } from '../marketHours';
import { newest } from '../newest';
import { Optional } from '../Optional';
import { ClientSteps, WorkCard } from '../WorkCard';
import { Welcome } from '../Welcome';
import { ExpenseCard } from './Expenses';
import { PoolCard } from './LeadPool';
import { MyTeams } from './MyTeams';
import { MyNotes } from './MyNotes';
import { byTeam, sum, useReport, type Person } from './report';

const MarketStrip = lazy(() => newest(() => import('../MarketStrip')));
const TeamCharts = lazy(async () => ({ default: (await newest(() => import('./TeamCharts'))).TeamCharts }));
const TeamPanel = lazy(async () => ({ default: (await newest(() => import('./TeamPerformance'))).TeamPanel }));

const Table = ({ rows, name, people }: { rows: Person[]; name: string; people?: boolean }) => <DataTable<Person> name={name} id={p => p.id} rows={rows} empty="Nobody to show yet" hint="People appear once they have a login and a sales role." sort="sales" filters={people ? [{ key: 'team', label: 'Team', options: [...new Set(rows.map(r => r.team))] }] : undefined}
  columns={[{ key: 'name', label: people ? 'Name' : 'Team', render: p => <><strong>{p.name}</strong>{people && <small>{ROLE_NAMES[p.role as Role]}, {p.team}</small>}</> }, { key: 'calls', label: 'Calls', right: true }, { key: 'interested', label: 'Interested', right: true }, { key: 'orders', label: 'Orders', right: true }, { key: 'paid', label: 'Paid', right: true }, { key: 'rate', label: 'Paid per 100 calls', right: true, value: p => p.calls ? Math.round(p.paid / p.calls * 1000) / 10 : 0 }, { key: 'sales', label: 'Verified sales', right: true, value: p => Number(p.sales), render: p => money(p.sales) }]} />;

export function Performance() {
  const [range, setRange] = useState<Range>(periodRange('This month')); const r = useReport(range); const p = r.data?.people ?? [];
  return <Page title="Performance" lead="Calls, orders and payments verified by Finance in the chosen period." actions={<PeriodPicker value={range} onChange={setRange} />}>{r.error ? <Card><Failed error={r.error} retry={r.reload} /></Card> : !r.data ? <Card><Skeleton lines={6} /></Card> : <>
    <Kpis items={[{ label: 'Calls', value: count(sum(p, 'calls')) }, { label: 'Interested', value: count(sum(p, 'interested')) }, { label: 'Orders', value: count(sum(p, 'orders')) }, { label: 'Paid orders', value: count(sum(p, 'paid')) }, { label: 'Verified sales', value: money(sum(p, 'sales')) }]} />
    {r.data.days.length > 1 && <div className="grid2"><Bars title="Calls by day" data={r.data.days.map(d => ({ day: d.day, value: Number(d.calls) }))} /><Bars title="Verified sales by day" format={money} data={r.data.days.map(d => ({ day: d.day, value: Number(d.sales) }))} /></div>}
    {byTeam(p).length > 1 && <Table name="Teams" rows={byTeam(p)} />}<Table name="People" rows={p} people /></>}</Page>;
}

/** The frame of every dashboard: five figures, then (except for Super admin, who only follows how people perform) the person's own work, the role's other sections in order of importance, and their notes. */
export function Board({ kpis, first, title = 'Your work now', add, children }: { kpis: KpiItem[]; first?: ReactNode; title?: string; add?: { label: string; to: string }; children?: ReactNode }) {
  const { role } = useMe(); const trading = tradingHours(useNow(30000));
  return <Page title="Dashboard" head={<Welcome />}>{trading && SEES_MARKET.includes(role) && <Optional><Suspense fallback={null}><MarketStrip /></Suspense></Optional>}<div className="board-kpis"><Kpis cards items={kpis} /></div>{first}{role !== 'super_admin' && <WorkCard title={title} add={add} />}{children}<MyNotes /></Page>;
}
/** Bar charts of managers, teams and people, for the roles that follow a sales floor. */
export const Performers = () => <Suspense fallback={<Card><Skeleton lines={6} /></Card>}><TeamCharts /></Suspense>;
export function MonthCalls({ title }: { title: string }) {
  const all = useReport(periodRange('This month'));
  return all.error ? <Card title={title}><Failed error={all.error} retry={all.reload} /></Card> : !all.data ? <Card title={title}><Skeleton /></Card> : <Bars title={title} data={all.data.days.map(d => ({ day: d.day, value: Number(d.calls) }))} />;
}
/** The dashboards of the roles that run a sales floor also follow teams and callers. */
const Panel = () => <Suspense fallback={<Card><Skeleton lines={5} /></Card>}><TeamPanel /></Suspense>;
const useMonth = () => { const p = useReport(periodRange('This month')).data?.people; return { interested: p && count(sum(p, 'interested')), paid: p && count(sum(p, 'paid')) }; };
const toCalls = () => go('daily');
export function Overview() {
  const c = useCounts(); const { role } = useMe(); const open = (id: ScreenId) => allowed(role).includes(id) ? () => go(id) : undefined; const o = c?.orders;
  return <Board kpis={[{ label: 'Verified sales this month', value: money(o?.sales_month), onClick: open('sales') }, { label: 'Active subscribers', value: count(c?.subscribers.active), onClick: open('subscribers') }, { label: 'Calls today', value: count(c?.calls_today), onClick: toCalls }, { label: 'Unassigned leads', value: count(c?.leads.pool), onClick: open('allocate') }, { label: 'Employees', value: count(c?.employees), onClick: open('employees') }]}
    ><Performers /><div className="grid2"><MonthCalls title="Calls each day this month" /><ClientSteps /></div><ExpenseCard /></Board>;
}
export function FloorBoard() {
  const c = useCounts(); const month = useMonth();
  return <Board kpis={[{ label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('performance') }, { label: 'Calls today', value: count(c?.calls_today), onClick: toCalls }, { label: 'Interested this month', value: month.interested ?? '\u2014', onClick: () => go('performance') }, { label: 'Paid orders this month', value: month.paid ?? '\u2014', onClick: () => go('clients') }, { label: 'Leads in the pool', value: count(c?.leads.pool), onClick: () => go('pool') }]}><div className="grid2"><PoolCard /><ClientSteps /></div><Performers /><MonthCalls title="Calls each day this month" /><Panel /></Board>;
}
/** A senior team leader follows several teams, so their teams come straight after their own work. */
function SeniorBoard() {
  const c = useCounts(); const month = useMonth();
  return <Board kpis={[{ label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('clients') }, { label: 'Calls today', value: count(c?.calls_today), onClick: toCalls }, { label: 'Interested this month', value: month.interested ?? '\u2014', onClick: toCalls }, { label: 'New clients to check', value: count(c?.orders.intake), onClick: () => go('clients/check') }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => go('leads/overdue') }]}><MyTeams /><Performers /><div className="grid2"><MonthCalls title="Calls each day this month" /><ClientSteps /></div></Board>;
}
export const TeamBoard = () => useMe().role === 'senior_team_lead' ? <SeniorBoard /> : <LeaderBoard />;
function LeaderBoard() {
  const c = useCounts(); const month = useMonth();
  return <Board kpis={[{ label: 'Verified sales this month', value: money(c?.orders.sales_month), onClick: () => go('clients') }, { label: 'Calls today', value: count(c?.calls_today), onClick: toCalls }, { label: 'Interested this month', value: month.interested ?? '\u2014', onClick: toCalls }, { label: 'Leads in the team', value: count(c?.leads.total), onClick: () => go('leads') }, { label: 'Overdue follow-ups', value: count(c?.leads.overdue), tone: c?.leads.overdue ? 'bad' : undefined, onClick: () => go('leads/overdue') }]}
    title="Your team’s work now"><Performers /><div className="grid2"><MonthCalls title="Calls each day this month" /><ClientSteps /></div><Panel /></Board>;
}
