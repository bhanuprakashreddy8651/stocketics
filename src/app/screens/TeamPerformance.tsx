import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { call, check, count, day, db, go, periodRange, PERIODS, personName, ROLE_NAMES, useData, when, type Period, type Range, type Role } from '../core';
import { Avatar, Card, DataTable, Dialog, Empty, Failed, Kpis, Page, Skeleton, Status, type Query } from '../ui';

/* What became of the leads given to each caller. Every figure opens the leads it counts, without the client's number. */
type Result = 'interested' | 'follow' | 'won' | 'missed' | 'refused' | 'invalid' | 'dnd' | 'pending';
type Sums = Record<Result | 'given' | 'overdue' | 'calls', number>;
interface Caller extends Sums { id: string; name: string; role: string; teamId: string | null; team: string; latest: string | null }
interface Group extends Sums { id: string; name: string; under: string; ids: string[]; latest: string | null }
interface Report { teams: { id: string; name: string; manager: string | null; leader: string | null }[]; people: Caller[] }
interface Given { id: string; name: string; status: string; language: string | null; city: string | null; caller: string; given_on: string | null; last_contact: string | null; follow_up: string | null; note: string }

const RESULTS: { key: Result; label: string; is: string[] }[] = [{ key: 'interested', label: 'Interested', is: ['Interested'] }, { key: 'follow', label: 'Follow-up', is: ['Call back', 'Follow-up'] }, { key: 'won', label: 'Became clients', is: ['Payment pending', 'Converted'] }, { key: 'missed', label: 'Not attended', is: ['Not reachable'] }, { key: 'refused', label: 'Not interested', is: ['Not interested'] }, { key: 'invalid', label: 'Invalid', is: ['Invalid'] }, { key: 'dnd', label: 'Do not call', is: ['Do not call'] }, { key: 'pending', label: 'Not called yet', is: ['New'] }];
const KEYS = [...RESULTS.map(r => r.key), 'given', 'overdue', 'calls'] as const;
const NO_TEAM = 'none';
const add = (rows: Sums[]) => Object.fromEntries(KEYS.map(k => [k, rows.reduce((n, r) => n + r[k], 0)])) as Sums;
const share = (n: number, of: number) => of ? `${Math.round(n / of * 100)}%` : '0%';

type Shown = { title: string; ids: string[]; result?: Result };
function LeadList({ shown, range, onClose }: { shown: Shown; range: Range | null; onClose: () => void }) {
  const only = RESULTS.find(r => r.key === shown.result);
  const load = async (q: Query) => {
    let query = db().rpc('team_leads', { p_staff: shown.ids, p_from: range?.from ?? null, p_to: range?.to ?? null }, { count: 'exact' }).select('*');
    if (only) query = query.in('status', only.is);
    const words = q.search.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim(); if (words) query = query.or(`name.ilike.*${words}*,city.ilike.*${words}*,caller.ilike.*${words}*`);
    const { data, error, count: total } = await query.order(q.sort || 'given_on', { ascending: !q.desc }).order('id').range(q.page * q.size, (q.page + 1) * q.size - 1);
    check(error); return { rows: (data ?? []) as Given[], total: total ?? 0 };
  };
  return <Dialog wide title={`${only?.label ?? 'All leads'}: ${shown.title}`} lead={range ? `Leads given from ${day(range.from)} to ${day(range.to)}` : 'Every lead held now'} onClose={onClose}><div className="dlg-body"><DataTable<Given> name={`${only?.label ?? 'Leads'} ${shown.title}`} id={l => l.id} load={load} search="Lead, city or caller" sort="given_on" empty="No leads here"
    columns={[{ key: 'name', label: 'Lead', sort: 'name', render: l => <><strong>{l.name}</strong>{l.note && <small>{l.note}</small>}</> }, { key: 'status', label: 'Result', sort: 'status', render: l => <Status value={l.status} /> }, { key: 'caller', label: 'Caller', sort: 'caller', value: l => personName(l.caller), hidden: shown.ids.length === 1 }, { key: 'language', label: 'Language', sort: 'language', hidden: true }, { key: 'city', label: 'City', sort: 'city', hidden: true }, { key: 'given_on', label: 'Given on', hidden: true, sort: 'given_on', value: l => l.given_on ? day(l.given_on) : '' }, { key: 'last_contact', label: 'Last contact', sort: 'last_contact', value: l => l.last_contact ? when(l.last_contact) : '' }, { key: 'follow_up', label: 'Next follow-up', sort: 'follow_up' }]} /></div></Dialog>;
}

/** One bar for each team or caller, split by result. The parts always add up to the leads given. */
function ResultBars({ groups, open, pick }: { groups: Group[]; open: (s: Shown) => void; pick?: (id: string) => void }) {
  const top = Math.max(1, ...groups.map(g => g.given));
  return <><ul className="legend">{RESULTS.map(r => <li key={r.key}><i className={`res-${r.key}`} />{r.label}</li>)}</ul>
    <div className="splits">{groups.map(g => <div key={g.id} className="split"><button className="split-name" disabled={!pick} title={pick ? `Show ${g.name}` : undefined} onClick={() => pick?.(g.id)}><strong>{g.name}</strong><small>{g.under}</small></button>
      <div className="split-track">{g.given ? <div className="split-bar" style={{ width: `${Math.max(4, g.given / top * 100)}%` }}>{RESULTS.filter(r => g[r.key] > 0).map(r => <button key={r.key} className={`res-${r.key}`} style={{ flexGrow: g[r.key] }} aria-label={`${g.name}, ${r.label}: ${count(g[r.key])}`} data-tip={`${r.label}: ${count(g[r.key])} (${share(g[r.key], g.given)})`} onClick={() => open({ title: g.name, ids: g.ids, result: r.key })} />)}</div> : <span className="muted small">No leads given</span>}</div>
      <strong className="num right">{count(g.given)}</strong></div>)}</div></>;
}

function useTeams() {
  const [period, setPeriod] = useState<Period | 'All time'>('All time'); const [range, setRange] = useState<Range | null>(null); const [team, setTeam] = useState(''); const [who, setWho] = useState('');
  const r = useData(() => call<Report>('team_performance', { p_from: range?.from ?? null, p_to: range?.to ?? null }), [range?.from ?? '', range?.to ?? ''], 'team-performance');
  const report = r.data ?? r.previous; const everyone = report?.people ?? []; const inTeam = everyone.filter(p => !team || (p.teamId ?? NO_TEAM) === team); const people = inTeam.filter(p => !who || p.id === who);
  const loose = everyone.some(p => !p.teamId); const teams = [...(report?.teams ?? []).map(t => ({ id: t.id, name: t.name, under: t.leader ? `Led by ${personName(t.leader)}` : 'No team leader' })), ...(loose ? [{ id: NO_TEAM, name: 'No team', under: 'Not in a team yet' }] : [])];
  const callers: Group[] = people.map(p => ({ ...p, name: personName(p.name), under: `${ROLE_NAMES[p.role as Role] ?? p.role}${team ? '' : `, ${p.team}`}`, ids: [p.id] })).sort((a, b) => b.given - a.given);
  const byTeam: Group[] = teams.map(t => { const rows = everyone.filter(p => (p.teamId ?? NO_TEAM) === t.id); return { ...add(rows), ...t, ids: rows.map(p => p.id), latest: null }; });
  const choose = (id: string) => { setTeam(id); setWho(''); };
  const filters = <div className="row team-pick"><label><span className="sr">Team</span><select className="input" value={team} onChange={e => choose(e.target.value)}><option value="">All teams</option>{teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    <label><span className="sr">Team member</span><select className="input" value={who} onChange={e => setWho(e.target.value)}><option value="">All members</option>{inTeam.map(p => <option key={p.id} value={p.id}>{personName(p.name)}</option>)}</select></label>
    <label><span className="sr">Period</span><select className="input" value={period} onChange={e => { const p = e.target.value as Period | 'All time'; setPeriod(p); setRange(p === 'All time' ? null : p === 'Custom' ? range ?? periodRange('This month') : periodRange(p)); }}><option>All time</option>{PERIODS.map(p => <option key={p}>{p}</option>)}</select></label>
    {period === 'Custom' && range && <><input className="input" aria-label="From" type="date" value={range.from} max={range.to} onChange={e => e.target.value && setRange({ ...range, from: e.target.value })} /><input className="input" aria-label="To" type="date" value={range.to} min={range.from} onChange={e => e.target.value && setRange({ ...range, to: e.target.value })} /></>}</div>;
  const title = who ? callers[0]?.name ?? 'Member' : team ? teams.find(t => t.id === team)?.name ?? 'Team' : 'All teams';
  return { r, report, range, team, who, setWho, choose, callers, byTeam, filters, title, total: add(callers) };
}

export function TeamPerformance() {
  const t = useTeams(); const [shown, open] = useState<Shown | null>(null); const ids = t.callers.map(c => c.id); const figure = (key: Result) => ({ value: count(t.total[key]), hint: share(t.total[key], t.total.given), onClick: () => open({ title: t.title, ids, result: key }) });
  const cell = (key: Result) => ({ key, label: RESULTS.find(r => r.key === key)!.label, right: true, value: (g: Group) => g[key], render: (g: Group) => g[key] ? <button className="figure num" onClick={() => open({ title: g.name, ids: g.ids, result: key })}>{count(g[key])}</button> : <span className="muted">0</span> });
  const teamsFirst = !t.team && !t.who && t.byTeam.length > 1;
  return <Page title="Team performance" lead="What happened to the leads given to each team and team member. Choose any figure to see those leads." actions={t.filters}>{t.r.error ? <Card><Failed error={t.r.error} retry={t.r.reload} /></Card> : !t.report ? <Card><Skeleton lines={6} /></Card> : !t.report.people.length ? <Card><Empty title="No team members to show yet">People appear here once they have a login, a calling role and a team.</Empty></Card> : <>
    <Kpis items={[{ label: 'Leads given', value: count(t.total.given), hint: `${count(t.total.calls)} calls made`, onClick: () => open({ title: t.title, ids }) }, { label: 'Not called yet', ...figure('pending') }, { label: 'Interested', ...figure('interested') }, { label: 'Follow-up', ...figure('follow'), hint: t.total.overdue ? `${count(t.total.overdue)} overdue in all` : 'None overdue' }, { label: 'Not attended', ...figure('missed') }, { label: 'Not interested', ...figure('refused') }, { label: 'Invalid', ...figure('invalid') }, { label: 'Became clients', ...figure('won') }]} />
    {teamsFirst && <Card title="Results by team"><ResultBars groups={t.byTeam} open={open} pick={t.choose} /></Card>}
    <Card title={`Results by team member${t.team || t.who ? `: ${t.title}` : ''}`} actions={(t.team || t.who) && <button className="btn sm" onClick={() => t.who ? t.setWho('') : t.choose('')}>{t.who ? 'Show the whole team' : 'Show all teams'}</button>}><ResultBars groups={t.callers.slice(0, 20)} open={open} pick={t.who ? undefined : t.setWho} />{t.callers.length > 20 && <p className="muted small">The 20 with the most leads. The table lists everyone.</p>}</Card>
    <DataTable<Group> key={t.team + t.who} name={`Team performance ${t.title}`} id={g => g.id} rows={t.callers} empty="Nobody in this team yet" hint="Add people to the team and they appear here." sort="given" search="Name or team"
      columns={[{ key: 'name', label: 'Team member', render: g => <span className="person"><Avatar name={g.name} /><span><strong>{g.name}</strong><small>{g.under}</small></span></span> }, { key: 'given', label: 'Given', right: true, render: g => <button className="figure num" onClick={() => open({ title: g.name, ids: g.ids })}>{count(g.given)}</button> }, { key: 'calls', label: 'Calls made', right: true, keep: true }, { ...cell('interested'), keep: true }, { ...cell('won'), keep: true }, cell('missed'), cell('pending'), cell('invalid'), cell('follow'), cell('refused'), { ...cell('dnd'), hidden: true }, { key: 'overdue', label: 'Overdue', right: true, hidden: true }, { key: 'latest', label: 'Last call', hidden: true, value: g => g.latest ?? '', render: g => g.latest ? when(g.latest) : '\u2014' }]} /></>}
    {shown && <LeadList shown={shown} range={t.range} onClose={() => open(null)} />}</Page>;
}

/** The same report in one card, for a manager's or team leader's first screen. */
export function TeamPanel() {
  const t = useTeams(); const [shown, open] = useState<Shown | null>(null); const teams = !t.team && !t.who && t.byTeam.length > 1; const groups = teams ? t.byTeam : t.callers;
  return <><Card title={teams ? 'Lead results by team' : `Lead results: ${t.title}`} actions={<button className="btn sm" onClick={() => go('team-performance')}>Full report<ArrowUpRight size={14} /></button>}><div className="stack">{t.filters}{t.r.error ? <Failed error={t.r.error} retry={t.r.reload} /> : !t.report ? <Skeleton /> : groups.length ? <ResultBars groups={groups.slice(0, 8)} open={open} pick={teams ? t.choose : t.who ? undefined : t.setWho} /> : <Empty title="No team members to show yet">People appear here once they join a team.</Empty>}</div></Card>{shown && <LeadList shown={shown} range={t.range} onClose={() => open(null)} />}</>;
}
