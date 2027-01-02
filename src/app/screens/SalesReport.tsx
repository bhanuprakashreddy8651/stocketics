import { useMemo, useState, type FormEvent } from 'react';
import { ChevronRight, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { addDays, call, count, day, isoDay, money, personName, ROLE_NAMES, useAction, useData, useMe, type Role } from '../core';
import { askReason, openForm } from '../forms';
import { Badge, Bars, Card, DataTable, Dialog, Empty, Failed, Flow, Kpis, Note, Page, Skeleton, Status, Tabs } from '../ui';

/* Sales, and what they pay. The database works out every amount; this screen only adds people up. */
type SalesRole = 'manager' | 'senior_team_lead' | 'team_lead' | 'employee';
interface SharePay { percent: number; basis: 'Own' | 'Team'; gross_sales: number; net: number; salary: number }
interface Seller { id: string; name: string; role: SalesRole; teamId: string | null; team: string | null; bossId: string | null; orders: number; gross: number; pay: SharePay | null; mine: boolean }
interface Team { id: string; name: string; managerId: string | null; manager: string | null; seniorId: string | null; senior: string | null; leaderId: string | null; leader: string | null }
interface Incentive { id: string; name: string; team: string | null; kind: 'Day' | 'Month'; day: string; sales: number; reward: number; label: string; status: 'To check' | 'In progress' | 'Verified' | 'Rejected'; reason: string | null; by: string | null; paid: boolean; decides: boolean }
interface Report { month: string; gst: number; sees_pay: boolean; teams: Team[]; people: Seller[]; sales: { id: string; day: string; amount: number }[]; incentives: Incentive[] }
interface Step { kind: 'Day' | 'Month'; sales: number; reward: number; label: string }
interface Rules { gst: number; roles: Record<SalesRole, number>; steps: Step[] }

const monthName = (m: string) => new Date(m.slice(0, 7) + '-15T12:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const nextMonth = (m: string) => { const d = new Date(m + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
const netOf = (gross: number, gst: number) => Math.trunc(gross / (1 + gst / 100));
const sum = (rows: { gross: number }[]) => rows.reduce((n, r) => n + Number(r.gross), 0);
const paidOn = (p: SharePay) => `${Number(p.percent)}% of ${p.basis === 'Team' ? 'team' : 'own'} net sales`;
const SALES_ROLES: SalesRole[] = ['employee', 'team_lead', 'senior_team_lead', 'manager'];

/* Who sells under whom ---------------------------------------------------------- */
interface Node { id: string; name: string; under: string; person?: Seller; below: Node[] }
/** Manager, senior team leader, team leader, member. Each person appears once; a level this viewer cannot see is left out. */
function tree(r: Report): Node[] {
  const left = new Map(r.people.map(p => [p.id, p])); const take = (id: string | null) => { const p = id ? left.get(id) : undefined; if (p) left.delete(p.id); return p; };
  const leaf = (p: Seller): Node => ({ id: p.id, name: personName(p.name), under: ROLE_NAMES[p.role], person: p, below: [] });
  const head = (id: string | null, name: string | null, role: Role, below: Node[], known = take(id)): Node[] => id && (known || name) ? [{ id, name: personName(known?.name ?? name), under: ROLE_NAMES[role], person: known, below }] : below;
  // Heads are taken out first, so nobody is also listed as a member of their own team.
  const heads = new Map<string, Seller>(); for (const t of r.teams) for (const id of [t.managerId, t.seniorId, t.leaderId]) { const p = take(id); if (p) heads.set(p.id, p); }
  for (const p of [...left.values()]) if (p.role === 'manager') { left.delete(p.id); heads.set(p.id, p); }
  const used = new Set<string>(); const headOf = (id: string | null) => { if (!id || used.has(id)) return undefined; used.add(id); return heads.get(id); };
  const team = (t: Team): Node => { const lead = headOf(t.leaderId); const members = r.people.filter(p => p.teamId === t.id && left.has(p.id)); members.forEach(p => left.delete(p.id)); return { id: t.id, name: t.leader ? personName(t.leader) : 'No team leader', under: `${ROLE_NAMES.team_lead}, ${t.name}`, person: lead, below: members.map(leaf) }; };
  const bosses = [...new Set([...r.teams.map(t => t.managerId), ...[...heads.values()].filter(p => p.role === 'manager').map(p => p.id)])];
  const nodes = bosses.flatMap(boss => { const own = r.teams.filter(t => t.managerId === boss); const seniors = [...new Set(own.map(t => t.seniorId).filter(Boolean) as string[])];
    const below = [...seniors.flatMap(s => head(s, own.find(t => t.seniorId === s)!.senior, 'senior_team_lead', own.filter(t => t.seniorId === s).map(team), headOf(s))), ...own.filter(t => !t.seniorId).map(team)];
    const loose = r.people.filter(p => boss && p.bossId === boss && left.has(p.id)); loose.forEach(p => left.delete(p.id));
    return head(boss, own[0]?.manager ?? null, 'manager', [...below, ...loose.map(leaf)], headOf(boss)); });
  return left.size ? [...nodes, { id: 'none', name: 'Not in a team yet', under: 'HR can add them to a team', below: [...left.values()].map(leaf) }] : nodes;
}
const everyone = (n: Node): Seller[] => [...(n.person ? [n.person] : []), ...n.below.flatMap(everyone)];

function Rows({ nodes, r, top, level = 0 }: { nodes: Node[]; r: Report; top: number; level?: number }) {
  return <>{[...nodes].map(n => ({ n, all: everyone(n) })).sort((a, b) => sum(b.all) - sum(a.all)).map(({ n, all }) => <Row key={n.id} n={n} all={all} r={r} top={top} level={level} />)}</>;
}
function Row({ n, all, r, top, level }: { n: Node; all: Seller[]; r: Report; top: number; level: number }) {
  const [open, setOpen] = useState(level < 1); const gross = sum(all); const own = Number(n.person?.gross ?? 0); const folds = n.below.length > 0; const earned = r.incentives.filter(i => i.id === n.person?.id && i.status !== 'Rejected').reduce((t, i) => t + Number(i.reward), 0); const pay = n.person?.pay;
  const line = <><span className="tree-who" style={{ paddingLeft: level * 20 }}><ChevronRight size={16} aria-hidden="true" className={`${folds ? '' : 'is-leaf'} ${open ? 'is-open' : ''}`} /><span><strong>{n.name}</strong><small>{n.under}</small></span></span>
    <span data-label="Own sales" className="num">{n.person ? money(own) : '\u2014'}</span><span data-label={folds ? 'With team' : 'Total'} className="num"><strong>{money(gross)}</strong><span className="meter"><i style={{ width: `${gross / top * 100}%` }} /></span></span><span data-label="Net" className="num">{money(netOf(gross, r.gst))}</span>
    {r.sees_pay && <span data-label="Salary from sales" className="num">{pay ? <>{money(pay.salary)}<small>{paidOn(pay)}</small></> : <small>{n.person ? 'Fixed salary' : ''}</small>}</span>}<span data-label="Incentives" className="num">{earned ? money(earned) : '\u2014'}</span></>;
  return <><div role="row">{folds ? <button className="tree-row" aria-expanded={open} onClick={() => setOpen(!open)}>{line}</button> : <div className="tree-row">{line}</div>}</div>{open && folds && <Rows nodes={n.below} r={r} top={top} level={level + 1} />}</>;
}
function Tree({ r }: { r: Report }) {
  const nodes = useMemo(() => tree(r), [r]); const top = Math.max(1, ...nodes.map(n => sum(everyone(n))));
  return <Card title="Sales by manager, team and person" flush>{nodes.length ? <div className={`tree ${r.sees_pay ? 'has-pay' : ''}`}><div className="tree-row tree-head" aria-hidden="true"><span>Name</span><span>Own sales</span><span>With team</span><span>Net</span>{r.sees_pay && <span>Salary from sales</span>}<span>Incentives</span></div><Rows nodes={nodes} r={r} top={top} /></div> : <Empty title="Nobody to show yet">People appear here once they have a login and a sales role.</Empty>}</Card>;
}

/* Incentives -------------------------------------------------------------------- */
const earnedFor = (i: Incentive) => i.kind === 'Day' ? `Sales on ${day(i.day)}` : `Sales in ${monthName(i.day)}`;
const decide = (items: Incentive[], p_approve: boolean, p_reason = '') => call<number>('decide_incentives', { p_items: items.map(i => ({ id: i.id, kind: i.kind, day: i.day })), p_approve, p_reason });
function Incentives({ r, own }: { r: Report; own?: boolean }) {
  const { act, busy } = useAction(); const is = (s: Incentive['status']) => r.incentives.filter(i => i.status === s); const ready = r.incentives.filter(i => i.decides && i.status === 'To check'); const worth = (l: Incentive[]) => money(l.reduce((n, i) => n + Number(i.reward), 0));
  return <>{ready.length > 1 && <Note><strong>{count(ready.length)} incentives are waiting for you,</strong> {worth(ready)} in total. <button className="btn primary sm" disabled={busy} onClick={() => openForm({ title: `Verify ${count(ready.length)} incentives`, lead: `${worth(ready)} in total. They join the next salary.`, submit: 'Verify all', done: 'Incentives verified.', fields: [], save: () => decide(ready, true) })}>Verify all</button></Note>}
    <DataTable<Incentive> name="Incentives" id={i => `${i.id} ${i.kind} ${i.day}`} rows={r.incentives} sort="day" empty="No incentives this month yet" hint={own ? 'Reach a step in one day or in the month to earn one.' : 'They appear here by themselves when a BDE / RM reaches a step.'} filters={[{ key: 'status', label: 'Status', options: ['To check', 'In progress', 'Verified', 'Rejected'] }]}
      kpis={show => [{ label: 'To check', value: worth(is('To check')), hint: `${is('To check').length} incentives`, tone: ready.length ? 'now' : undefined, onClick: () => show({ status: 'To check' }) }, { label: 'Verified', value: worth(is('Verified')), hint: `${is('Verified').filter(i => i.paid).length} already in a salary`, onClick: () => show({ status: 'Verified' }) }, { label: 'Still counting', value: worth(is('In progress')), hint: 'The day or month is not over', onClick: () => show({ status: 'In progress' }) }]}
      columns={[{ key: 'name', label: own ? 'Earned for' : 'BDE / RM', value: i => own ? earnedFor(i) : personName(i.name), render: i => own ? <strong>{earnedFor(i)}</strong> : <><strong>{personName(i.name)}</strong><small>{earnedFor(i)}</small></> }, { key: 'sales', label: 'Gross sales', right: true, value: i => Number(i.sales), render: i => money(i.sales) }, { key: 'reward', label: 'Incentive', right: true, keep: true, value: i => Number(i.reward), render: i => <><strong>{money(i.reward)}</strong>{i.label && <small>{i.label}</small>}</> }, { key: 'status', label: 'Status', render: i => <><Status value={i.status} />{(i.reason || i.paid) && <small>{i.reason ?? 'In the salary'}</small>}</> }, { key: 'team', label: 'Team', hidden: true }, { key: 'by', label: 'Checked by', hidden: true }, { key: 'day', label: 'Day', hidden: true, render: i => day(i.day) }]}
      actions={i => i.decides && i.status !== 'In progress' && <>{i.status !== 'Verified' && <button className="btn primary sm" disabled={busy} onClick={() => void act(() => decide([i], true), 'Verified. It joins the next salary.')}>Verify</button>}{i.status !== 'Rejected' && <button className="btn sm" disabled={busy} onClick={() => askReason(`Reject ${money(i.reward)} for ${personName(i.name)}`, 'Reject', why => decide([i], false, why), 'Incentive rejected.')}>Reject</button>}</>} /></>;
}

/* Salary shares, set by Admin ------------------------------------------------------ */
const setShare = (p: Seller, rules: Rules, month: string) => openForm({ title: `Salary of ${personName(p.name)}`, lead: `${ROLE_NAMES[p.role]}. The usual share for this role is ${rules.roles[p.role]}%.`, submit: 'Save', done: 'Salary updated.', fields: [
  { name: 'how', label: 'Paid by', type: 'select', required: true, options: ['Share of net sales', 'Fixed salary'], value: 'Share of net sales' },
  { name: 'p', label: 'Percentage', type: 'number', min: 1, max: 100, step: '0.01', required: true, value: p.pay?.percent ?? rules.roles[p.role], show: v => v.how !== 'Fixed salary' },
  ...(p.role === 'employee' ? [] : [{ name: 'b', label: 'Whose sales count', type: 'select' as const, required: true, options: [{ value: 'Own', label: 'Only their own' }, { value: 'Team', label: 'Everyone under them, and their own' }], value: p.pay?.basis ?? (p.role === 'manager' ? 'Team' : 'Own'), show: (v: Record<string, unknown>) => v.how !== 'Fixed salary' }]),
  { name: 'm', label: 'Starts from', type: 'month', required: true, max: nextMonth(isoDay().slice(0, 7)), value: month, help: 'Earlier months keep their salary.' }],
  save: v => call('set_pay_rate', { p_employee: p.id, p_percent: v.how === 'Fixed salary' ? null : Number(v.p), p_basis: v.how === 'Fixed salary' ? 'Own' : v.b ?? 'Own', p_month: v.m + '-01' }) });
function Shares({ r, rules, month, edits }: { r: Report; rules?: Rules; month: string; edits: boolean }) {
  const managerOf = (p: Seller) => { const t = r.teams.find(x => x.id === p.teamId || x.leaderId === p.id || x.seniorId === p.id); return personName(t?.manager ?? r.people.find(x => x.id === p.bossId)?.name ?? '') || 'No manager'; };
  const managers = [...new Set(r.people.filter(p => p.role !== 'manager').map(managerOf))].sort(); const unset = r.people.filter(p => !p.pay).length;
  return <>{edits && unset > 0 && rules && <Note><strong>{count(unset)} {unset === 1 ? 'person has' : 'people have'} a fixed salary.</strong> Give everyone who was never set up their role’s usual share in one step. <button className="btn primary sm" onClick={() => openForm({ title: 'Use the usual shares', lead: <>{SALES_ROLES.map(k => `${ROLE_NAMES[k]} ${rules.roles[k]}%`).join(', ')}. Managers are paid on everyone under them. People you already set up keep theirs.</>, submit: 'Use these shares', done: (n: number) => n ? `${n} ${n === 1 ? 'person' : 'people'} set up.` : 'Everyone was already set up.', fields: [{ name: 'm', label: 'Starts from', type: 'month', required: true, max: nextMonth(isoDay().slice(0, 7)), value: month }], save: v => call('use_role_rates', { p_month: v.m + '-01' }) })}>Use the usual shares</button></Note>}
    <DataTable<Seller> name="Salary shares" id={p => p.id} rows={r.people} sort="name" desc={false} search="Name or team" empty="Nobody to show yet" filters={[{ key: 'role', label: 'Role', options: SALES_ROLES.map(k => ROLE_NAMES[k]) }, { key: 'manager', label: 'Manager', options: managers }, { key: 'team', label: 'Team', options: r.teams.map(t => t.name) }]}
      columns={[{ key: 'name', label: 'Employee', value: p => personName(p.name), render: p => <><strong>{personName(p.name)}</strong><small>{[ROLE_NAMES[p.role], p.team].filter(Boolean).join(', ')}</small></> }, { key: 'pct', label: 'Salary', keep: true, value: p => Number(p.pay?.percent ?? 0), render: p => p.pay ? <><Badge tone="info">{Number(p.pay.percent)}%</Badge><small>{p.pay.basis === 'Team' ? 'of the team’s net sales' : 'of own net sales'}</small></> : <Badge>Fixed salary</Badge> }, { key: 'net', label: 'Net sales', right: true, value: p => Number(p.pay?.net ?? 0), render: p => p.pay ? money(p.pay.net) : '\u2014' }, { key: 'salary', label: `Salary for ${monthName(r.month)}`, right: true, value: p => Number(p.pay?.salary ?? 0), render: p => p.pay ? <strong>{money(p.pay.salary)}</strong> : '\u2014' }, { key: 'role', label: 'Role', hidden: true, value: p => ROLE_NAMES[p.role] }, { key: 'manager', label: 'Manager', hidden: true, value: managerOf }, { key: 'team', label: 'Team', hidden: true, value: p => p.team ?? '' }]}
      actions={p => edits && rules && !p.mine && <button className="btn sm" onClick={() => setShare(p, rules, month)}>Set salary</button>} /></>;
}
/** The GST rate, the usual shares and every reward step, all in one place. */
function RulesForm({ rules, onClose }: { rules: Rules; onClose: () => void }) {
  const [gst, setGst] = useState(String(rules.gst)); const [roles, setRoles] = useState(() => Object.fromEntries(SALES_ROLES.map(k => [k, String(rules.roles[k])]))); const [steps, setSteps] = useState(() => rules.steps.map((s, i) => ({ key: i, kind: s.kind, sales: String(s.sales), reward: String(s.reward), label: s.label }))); const { act, busy } = useAction();
  const edit = (key: number, v: Partial<(typeof steps)[number]>) => setSteps(steps.map(s => s.key === key ? { ...s, ...v } : s));
  const save = (e: FormEvent) => { e.preventDefault(); void act(async () => { await call('save_pay_rules', { p_gst: Number(gst), p_roles: roles, p_steps: steps.map(s => ({ kind: s.kind, sales: Number(s.sales), reward: Number(s.reward), label: s.label })) }); onClose(); }, 'Pay rules saved.'); };
  const list = (kind: Step['kind'], title: string, note: string) => <section><h3>{title}</h3><p className="muted small">{note}</p><div className="steps-edit">{steps.filter(s => s.kind === kind).map(s => <div key={s.key}><label><span>Sales of (₹)</span><input className="input" type="number" min="1" required value={s.sales} onChange={e => edit(s.key, { sales: e.target.value })} /></label><label><span>Pays (₹)</span><input className="input" type="number" min="1" required value={s.reward} onChange={e => edit(s.key, { reward: e.target.value })} /></label><label><span>Name (optional)</span><input className="input" maxLength={60} value={s.label} onChange={e => edit(s.key, { label: e.target.value })} /></label><button type="button" className="btn sm" aria-label="Remove this step" onClick={() => setSteps(steps.filter(x => x.key !== s.key))}><Trash2 size={15} /></button></div>)}</div><button type="button" className="btn sm" onClick={() => setSteps([...steps, { key: Math.max(0, ...steps.map(s => s.key)) + 1, kind, sales: '', reward: '', label: '' }])}><Plus size={14} />Add a step</button></section>;
  return <Dialog wide firm title="Pay rules" lead="These apply to everyone. Incentives that were already checked keep their amount." onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}><div className="dlg-body">
    <section><h3>GST and usual salary shares</h3><div className="steps-edit is-rates"><div><label><span>GST (%)</span><input className="input" type="number" min="0" max="99" step="0.01" required value={gst} onChange={e => setGst(e.target.value)} /></label>{SALES_ROLES.map(k => <label key={k}><span>{ROLE_NAMES[k]} (%)</span><input className="input" type="number" min="1" max="100" step="0.01" required value={roles[k]} onChange={e => setRoles({ ...roles, [k]: e.target.value })} /></label>)}</div></div></section>
    {list('Day', 'Daily incentive', 'Counts one day’s gross sales. Only the highest step reached is paid.')}{list('Month', 'Monthly bonus', 'Counts the whole month’s gross sales. Only the highest step reached is paid.')}</div>
    <div className="dlg-foot"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>Save rules</button></div></form></Dialog>;
}

/* The steps to reach --------------------------------------------------------------- */
function Ladder({ title, note, steps, reached }: { title: string; note: string; steps: Step[]; reached?: number }) {
  const next = reached == null ? undefined : steps.find(s => Number(s.sales) > reached);
  return <Card title={title}><p className="muted">{reached == null ? note : next ? <>Sell <strong className="num">{money(Number(next.sales) - reached)}</strong> more to earn <strong className="num">{money(next.reward)}</strong>.</> : steps.length ? 'You have reached the highest step.' : 'No steps are set.'}</p>
    <ol className="ladder">{steps.map(s => { const done = reached != null && reached >= Number(s.sales); return <li key={s.sales} className={done ? 'is-done' : s === next ? 'is-next' : ''}><span className="num">{money(s.sales)}</span><span className="meter"><i style={{ width: `${reached == null ? 0 : Math.min(100, reached / Number(s.sales) * 100)}%` }} /></span><strong className="num">{money(s.reward)}{s.label && <small>{s.label}</small>}</strong></li>; })}</ol></Card>;
}

type TabId = 'sales' | 'incentives' | 'shares';
export function SalesReport() {
  const me = useMe(); const now = isoDay(); const [month, setMonth] = useState(now.slice(0, 7)); const [tab, setTab] = useState<TabId>('sales'); const [ruling, setRuling] = useState(false);
  const got = useData(() => call<Report>('sales_report', { p_month: month + '-01' }), [month], 'sales-report'); const set = useData(() => call<Rules>('pay_settings'), [], 'pay-settings'); const r = got.data; const rules = set.data ?? undefined;
  const own = me.role === 'employee'; const mine = r?.people.find(p => p.mine); const edits = me.role === 'admin'; const gst = r?.gst ?? 18; const gross = r ? sum(r.people) : 0; const waiting = r?.incentives.filter(i => i.decides && i.status === 'To check').length ?? 0;
  const last = addDays(nextMonth(month) + '-01', -1); const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => { const d = `${month}-${String(i + 1).padStart(2, '0')}`; return { day: d, value: (r?.sales ?? []).filter(s => s.day === d).reduce((n, s) => n + Number(s.amount), 0) }; });
  const ladder = (kind: Step['kind']) => (rules?.steps ?? []).filter(s => s.kind === kind); const today = month === now.slice(0, 7); const extra = (r?.incentives ?? []).filter(i => i.status !== 'Rejected').reduce((n, i) => n + Number(i.reward), 0);
  return <Page title="Sales report" lead={own ? 'Your verified sales, and what they earn you.' : 'Every verified sale, from the manager down to each team member.'} actions={<><input className="input" style={{ width: 'auto' }} type="month" aria-label="Month" max={now.slice(0, 7)} value={month} onChange={e => e.target.value && setMonth(e.target.value)} />{edits && rules && <button className="btn" onClick={() => setRuling(true)}><SlidersHorizontal size={16} />Pay rules</button>}</>}>
    <Flow steps={[{ title: 'Sale verified', text: 'Finance confirms the payment' }, { title: 'Net sales', text: `Gross sales without ${Number(gst)}% GST` }, { title: 'Salary', text: 'A percentage of net sales, set by Admin' }, { title: 'Incentive', text: 'Checked by the manager or Admin' }, { title: 'Payroll', text: 'HR adds both up. Finance pays' }]} />
    {got.error ? <Card><Failed error={got.error} retry={got.reload} /></Card> : !r ? <Card><Skeleton lines={6} /></Card> : <>
      <Kpis items={[{ label: 'Gross sales', value: money(gross), hint: monthName(month) }, { label: 'Net sales', value: money(netOf(gross, gst)), hint: `Without ${Number(gst)}% GST` }, { label: 'Paid orders', value: count(r.people.reduce((n, p) => n + p.orders, 0)) }, ...(own || (mine?.pay && !r.sees_pay) ? [{ label: 'Your salary from sales', value: mine?.pay ? money(mine.pay.salary) : 'Fixed', hint: mine?.pay ? paidOn(mine.pay) : 'Not based on sales' }] : []), { label: own ? 'Your incentives' : 'Incentives earned', value: money(extra), hint: waiting ? `${waiting} for you to check` : undefined, tone: waiting ? 'now' : undefined, onClick: () => setTab('incentives') }]} />
      <Tabs<TabId> value={tab} onChange={setTab} items={[{ id: 'sales', label: own ? 'My sales' : 'Sales' }, { id: 'incentives', label: 'Incentives', count: waiting || undefined }, ...(r.sees_pay ? [{ id: 'shares' as const, label: 'Salary percentages' }] : [])]} />
      {tab === 'incentives' ? <Incentives key={month} r={r} own={own} /> : tab === 'shares' && r.sees_pay ? <Shares r={r} rules={rules} month={month} edits={edits} /> : <>{!own && <Tree key={month} r={r} />}<Bars title={`Gross sales each day in ${monthName(month)}`} data={days} format={money} /></>}
      {tab !== 'shares' && rules && <div className="grid2"><Ladder title="Daily incentive" note="One day’s gross sales. Only the highest step reached is paid." steps={ladder('Day')} reached={own && today ? days.find(d => d.day === now)?.value : undefined} /><Ladder title="Monthly bonus" note="The whole month’s gross sales. Only the highest step reached is paid." steps={ladder('Month')} reached={own ? gross : undefined} /></div>}</>}
    {ruling && rules && <RulesForm rules={rules} onClose={() => setRuling(false)} />}</Page>;
}
