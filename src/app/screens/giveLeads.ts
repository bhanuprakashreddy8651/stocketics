import { leadLanguages } from '../../utils/leadLanguages';
import { call, count, errorText, toast } from '../core';
import { openForm, type FieldSpec, type Values } from '../forms';
import type { Follow, WonStock } from './pool';

export interface Caller { id: string; name: string; role: string; teamId: string | null; languages: string[]; native?: string; paused: boolean; onLeave: boolean; uncalled: number; overdue: number }
export interface Floor { teams: { id: string; name: string; leader: string | null; pool: number }[]; callers: Caller[] }
export const inTeam = (b: Floor, id: string) => b.callers.filter(x => x.teamId === id);
export const names = (b: Floor, id: string) => inTeam(b, id).map(x => x.name).join(', ');
/** Who receives leads: a team first, then one of its employees by name or the whole team. */
export const whoFields = (b: Floor, boss: boolean, preset: { team?: string; who?: string } = {}): FieldSpec[] => [
  { name: 'team', label: 'Team', type: 'select', required: true, clears: 'who', value: preset.team ?? (b.teams.length === 1 ? b.teams[0].id : ''), options: b.teams.map(t => ({ value: t.id, label: t.leader ? `${t.name}, led by ${t.leader}` : t.name })), helpFor: v => v.team ? names(b, v.team) || 'Nobody in this team can take leads yet.' : '' },
  { name: 'who', label: 'Employee', type: 'select', required: true, value: preset.who, optionsFor: v => { const t = b.teams.find(x => x.id === v.team); return [...(boss && t?.leader ? [{ value: 'team', label: `Whole team (${t.leader} shares them out)` }] : []), ...inTeam(b, v.team).map(x => ({ value: x.id, label: `${x.name} (${x.onLeave ? 'on leave' : `${count(x.uncalled)} not called`})` }))]; }, helpFor: v => { const x = b.callers.find(y => y.id === v.who); return !v.team ? 'Choose a team first.' : x?.languages.length ? `Speaks ${x.languages.join(', ')}.` : ''; } }];
export const employeeOf = (v: Values) => v.who === 'team' ? null : v.who;
export const saidTo = (b: Floor, v: Values, n: number) => `${count(n)} ${n === 1 ? 'lead' : 'leads'} given to ${v.who === 'team' ? `team ${b.teams.find(t => t.id === v.team)?.name}` : b.callers.find(x => x.id === v.who)?.name}.`;

/** Hands past follow-ups to staff as leads to call. Earlier calls and notes stay with each lead. */
export async function giveAgain(stock: Follow[], preset: { language?: string; status?: string } = {}) {
  try {
    const b = await call<Floor>('allocation_board'); const ready = (language: string, status = '') => stock.filter(f => f.language === language && (!status || f.status === status)).reduce((n, f) => n + f.ready, 0);
    const languages = [...leadLanguages, 'Not set'].filter(l => ready(l)); const first = preset.language && ready(preset.language, preset.status) ? preset.language : languages.length === 1 ? languages[0] : '';
    openForm({ title: 'Give follow-ups again', lead: 'They go to the caller as leads to call, with their earlier calls and notes. A client with a call promised for today or later stays with their caller.', submit: 'Give again', done: (said: string) => said,
      fields: [{ name: 'language', label: 'Language', type: 'select', required: true, value: first, options: languages.map(l => ({ value: l, label: `${l === 'Not set' ? 'No language' : l} (${count(ready(l))} ready)` })) },
        { name: 'status', label: 'Last response', type: 'select', value: preset.status ?? '', optionsFor: v => FOLLOW.map(s => ({ value: s, label: v.language ? `${s} (${count(ready(v.language, s))} ready)` : s })), helpFor: v => v.status ? '' : 'Leave as Choose to include every response.' },
        { name: 'n', label: 'How many', type: 'number', min: 1, max: 5000, step: '1', required: true, value: 50, wide: true, helpFor: v => v.language ? `${count(ready(v.language, v.status))} ready to give, longest untouched first.` : '' }, ...whoFields(b, true)],
      save: async v => saidTo(b, v, await call<number>('give_follow_ups', { p_language: v.language, p_status: v.status || '', p_count: Number(v.n), p_team: v.team, p_employee: employeeOf(v) })) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
export const FOLLOW = ['Interested', 'Call back', 'Follow-up', 'Not reachable', 'Not interested'];
const KINDS = [{ value: 'Ended', label: 'Subscription ended, not renewed' }, { value: 'Unpaid', label: 'Agreed to pay, but did not pay' }] as const;
/** Hands clients who stopped responding to a team or caller, to win them again. */
export async function giveWon(stock: WonStock[], preset: { language?: string; kind?: string } = {}) {
  try {
    const b = await call<Floor>('allocation_board'); const ready = (kind: string, language = '') => stock.filter(s => s.kind === kind && (!language || s.language === language)).reduce((n, s) => n + s.ready, 0); const languages = (kind: string) => [...new Set(stock.filter(s => s.kind === kind && s.ready).map(s => s.language))].sort();
    const kind = preset.kind ?? KINDS.find(k => ready(k.value))?.value ?? 'Ended'; const first = preset.language && ready(kind, preset.language) ? preset.language : languages(kind).length === 1 ? languages(kind)[0] : '';
    openForm({ title: 'Give clients again', lead: 'They go to the caller with their earlier calls and notes. Sales already made stay with the person who made them.', submit: 'Give again', done: (said: string) => said, fields: [
      { name: 'kind', label: 'Which clients', type: 'select', required: true, wide: true, value: kind, clears: 'language', options: KINDS.map(k => ({ value: k.value, label: `${k.label} (${count(ready(k.value))} ready)` })), helpFor: v => v.kind === 'Unpaid' ? 'The unpaid order closes, and the client becomes a lead to call.' : 'They appear under Payments on the caller’s calling desk, to renew.' },
      { name: 'language', label: 'Language', type: 'select', required: true, value: first, optionsFor: v => languages(v.kind).map(l => ({ value: l, label: `${l === 'Not set' ? 'No language' : l} (${count(ready(v.kind, l))} ready)` })) },
      { name: 'n', label: 'How many', type: 'number', min: 1, max: 500, step: '1', required: true, value: 20 }, ...whoFields(b, true)],
      save: async v => saidTo(b, v, await call<number>('give_won', { p_language: v.language, p_kind: v.kind, p_count: Number(v.n), p_team: v.team, p_employee: employeeOf(v) })) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
