import { ArrowRight, MessagesSquare } from 'lucide-react';
import { call, count, go, isoDay, money, periodRange, personName, useData } from '../core';
import { Avatar, Badge, Card, Empty, Failed, Skeleton } from '../ui';
import type { Person, Team } from './DailyReport';

type Report = { teams: Team[]; people: Person[] };
const report = (from: string, to: string) => call<Report>('calling_report', { p_from: from, p_to: to });
/** One card for each team under a senior team leader. The team with the most missed follow-ups comes first. */
export function MyTeams() {
  const today = isoDay(); const month = periodRange('This month');
  const now = useData(() => report(today, today), [today, today], 'calling-report'); const all = useData(() => report(month.from, month.to), [month.from, month.to], 'calling-report'); const here = useData(() => call<{ id: string; state: string }[]>('team_presence'), [], 'presence');
  const data = now.data ?? now.previous; const sold = all.data ?? all.previous;
  if (now.error) return <Card title="My teams"><Failed error={now.error} retry={now.reload} /></Card>; if (!data) return <Card title="My teams"><Skeleton lines={5} /></Card>;
  if (!data.teams.length) return <Card title="My teams"><Empty title="No teams yet">HR chooses the teams you look after. They show here straight away.</Empty></Card>;
  const sum = (people: Person[], k: 'calls' | 'interested' | 'overdue' | 'sales') => people.reduce((n, p) => n + Number(p[k]), 0);
  const rows = data.teams.map(t => { const people = data.people.filter(p => p.teamId === t.id); return { t, people, calls: sum(people, 'calls'), interested: sum(people, 'interested'), overdue: sum(people, 'overdue'), sales: sold && sum(sold.people.filter(p => p.teamId === t.id), 'sales'), active: here.data?.filter(x => x.state !== 'Offline' && people.some(p => p.id === x.id)).length }; }).sort((a, b) => b.overdue - a.overdue || a.calls - b.calls || a.t.name.localeCompare(b.t.name));
  return <section className="my-teams" aria-label="My teams"><h2>My teams</h2><div>{rows.map(({ t, people, calls, interested, overdue, sales, active }) => <article key={t.id} className="card my-team"><header><Avatar name={t.leader ? personName(t.leader) : t.name} size={42} /><div className="grow"><h3>{t.leader ? personName(t.leader) : 'No team leader'}</h3><small>{t.name}, {count(people.length)} {people.length === 1 ? 'person' : 'people'}</small></div>{overdue ? <Badge tone="bad">{count(overdue)} missed</Badge> : <Badge tone="ok">On track</Badge>}</header>
    <dl><div><dt>Calls today</dt><dd className="num">{count(calls)}</dd></div><div><dt>Interested today</dt><dd className="num">{count(interested)}</dd></div><div><dt>Active now</dt><dd className="num">{active === undefined ? '\u2014' : `${count(active)} of ${count(people.length)}`}</dd></div><div><dt>Sales this month</dt><dd className="num">{sales === undefined ? '\u2014' : money(sales)}</dd></div></dl>
    <footer><button className="btn sm" onClick={() => go(`chat/${t.id}`)}><MessagesSquare size={14} />Message team</button><button className="btn sm primary" onClick={() => go(`daily/${t.id}`)}>See the team<ArrowRight size={14} /></button></footer></article>)}</div></section>;
}
