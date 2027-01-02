import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { call, count, day, money, periodRange, personName, ROLE_NAMES, useData, useMe, type Period } from '../core';
import { Avatar, Card, Empty, Failed, Skeleton } from '../ui';
import { OnePerson, type Person, type Team } from './DailyReport';

type Measure = 'sales' | 'calls' | 'interested' | 'clients';
const MEASURES: { key: Measure; label: string; none: string }[] = [{ key: 'sales', label: 'Verified sales', none: 'No payments were verified in this period.' }, { key: 'calls', label: 'Calls', none: 'No calls were made in this period.' }, { key: 'interested', label: 'Interested', none: 'Nobody was marked interested in this period.' }, { key: 'clients', label: 'Clients', none: 'No clients were added in this period.' }];
const TIMES: Period[] = ['Today', 'Yesterday', 'This week', 'This month', 'Previous month']; const SHOWN = 5; const ALONE = 'none';
interface Row { id: string; name: string; under: string; people: Person[] }

/** One bar for each manager, team or person, the best first. Choosing a bar narrows the charts after it. */
function RankBars({ title, rows, measure, picked, pick, none }: { title: string; rows: Row[]; measure: Measure; picked?: string; pick: (id: string) => void; none: string }) {
  const [all, setAll] = useState(false); const show = measure === 'sales' ? money : count; const total = (r: Row) => r.people.reduce((n, p) => n + Number(p[measure]), 0);
  const list = rows.map(r => ({ ...r, value: total(r) })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)); const top = Math.max(1, ...list.map(r => r.value));
  return <section className="card rank"><header><h3>{title}</h3><span className="muted small num">{count(rows.length)}</span></header>
    {!list.length ? <Empty title="Nobody here yet">HR adds people on the Teams screen.</Empty> : <><ol>{(all ? list : list.slice(0, SHOWN)).map(r => <li key={r.id}><button aria-pressed={picked === undefined ? undefined : picked === r.id} className={picked && picked !== r.id ? 'dim' : ''} onClick={() => pick(r.id)} title={`${r.name}: ${show(r.value)}`}>
      <Avatar name={r.name} size={32} /><span className="rank-name"><strong>{r.name}</strong><small>{r.under}</small></span><strong className="num rank-value">{show(r.value)}</strong><span className="rank-track"><i style={{ width: `${r.value / top * 100}%` }} /></span></button></li>)}</ol>
      {!list.some(r => r.value) && <p className="muted small">{none}</p>}{list.length > SHOWN && <button className="btn ghost sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${count(list.length)}`}</button>}</>}</section>;
}

/** Managers, then senior team leaders where there are any, then their teams, then the people in them, compared on one measure. Each role sees only the staff it may see. */
export function TeamCharts() {
  const { role } = useMe();
  const [period, setPeriod] = useState<Period>('This month'); const [measure, setMeasure] = useState<Measure>('sales'); const [manager, setManager] = useState(''); const [senior, setSenior] = useState(''); const [team, setTeam] = useState(''); const [shown, setShown] = useState<Person | null>(null);
  const range = periodRange(period); const r = useData(() => call<{ teams: Team[]; people: Person[] }>('calling_report', { p_from: range.from, p_to: range.to }), [range.from, range.to], 'calling-report'); const data = r.data ?? r.previous;
  const teams = data?.teams ?? []; const people = data?.people ?? []; const loose = people.filter(p => !teams.some(t => t.id === p.teamId)); const under = (t: Team) => people.filter(p => p.teamId === t.id); const boss = (t: Team) => t.managerId ?? ALONE;
  const managers: Row[] = [...new Set(teams.map(boss))].map(id => { const own = teams.filter(t => boss(t) === id); return { id, name: id === ALONE ? 'No manager' : personName(own[0].manager!), under: `${count(own.length)} ${own.length === 1 ? 'team' : 'teams'}`, people: own.flatMap(under) }; });
  const underManager = teams.filter(t => !manager || boss(t) === manager); const seniors: Row[] = [...new Set(underManager.flatMap(t => t.seniorId ?? []))].map(id => { const own = underManager.filter(t => t.seniorId === id); return { id, name: personName(own[0].senior!), under: `${count(own.length)} ${own.length === 1 ? 'team' : 'teams'}`, people: own.flatMap(under) }; }); const inManager = underManager.filter(t => !senior || t.seniorId === senior); const groups: Row[] = [...inManager.map(t => ({ id: t.id, name: t.name, under: t.leader ? `Led by ${personName(t.leader)}` : 'No team leader', people: under(t) })), ...(!manager && !senior && loose.length && teams.length ? [{ id: ALONE, name: 'No team', under: 'Not in a team yet', people: loose }] : [])];
  const members: Row[] = (team ? groups.filter(g => g.id === team) : groups.length ? groups : [{ id: ALONE, name: '', under: '', people: loose }]).flatMap(g => g.people).map(p => ({ id: p.id, name: personName(p.name), under: [ROLE_NAMES[p.role], teams.find(t => t.id === p.teamId)?.name].filter(Boolean).join(', '), people: [p] }));
  const now = MEASURES.find(m => m.key === measure)!; const showManagers = managers.length > 0 && ['super_admin', 'admin', 'hr'].includes(role); const showSeniors = seniors.length > 0 && ['super_admin', 'admin', 'hr', 'manager'].includes(role); const showTeams = groups.length > 1 || showManagers; const same = { measure, none: now.none };
  return <section className="perf" aria-label="Team performance"><div className="perf-head"><div className="grow"><h2>Who is performing</h2><p className="muted small">{range.from === range.to ? day(range.from) : `${day(range.from)} to ${day(range.to)}`}. {showTeams ? 'Choose a bar to see the people behind it.' : 'Choose a person to see their calls.'}</p></div>
      <div className="chips" role="group" aria-label="Compare by">{MEASURES.map(m => <button key={m.key} className="chip" aria-pressed={measure === m.key} onClick={() => setMeasure(m.key)}>{m.label}</button>)}</div>
      <label><span className="sr">Period</span><select className="input" value={period} onChange={e => setPeriod(e.target.value as Period)}>{TIMES.map(p => <option key={p}>{p}</option>)}</select></label>{(manager || senior || team) && <button className="btn sm" onClick={() => { setManager(''); setSenior(''); setTeam(''); }}><RotateCcw size={14} />Show everyone</button>}</div>
    {r.error ? <Card><Failed error={r.error} retry={r.reload} /></Card> : !data ? <Card><Skeleton lines={6} /></Card> : <div className="perf-grid">
      {showManagers && <RankBars title="Managers" rows={managers} picked={manager} pick={id => { setManager(manager === id ? '' : id); setSenior(''); setTeam(''); }} {...same} />}
      {showSeniors && <RankBars title="Senior team leaders" rows={seniors} picked={senior} pick={id => { setSenior(senior === id ? '' : id); setTeam(''); }} {...same} />}
      {showTeams && <RankBars title="Teams and team leaders" rows={groups} picked={team} pick={id => setTeam(team === id ? '' : id)} {...same} />}
      <RankBars key={manager + senior + team} title={team ? `Members of ${groups.find(g => g.id === team)?.name ?? 'the team'}` : 'Team members'} rows={members} pick={id => setShown(people.find(p => p.id === id) ?? null)} {...same} /></div>}
    {shown && <OnePerson person={shown} range={range} onClose={() => setShown(null)} />}</section>;
}
