import { call, count, list, personName, toast, errorText } from '../core';
import { openForm } from '../forms';
import type { Lead } from './leadData';

interface Caller { id: string; name: string; teamId: string | null; onLeave: boolean; uncalled: number }
/** Gives a lead to another caller in the teams this person leads. Its history and next call stay with it. */
export async function moveLead(l: Lead) {
  try {
    const b = await call<{ teams: { id: string; name: string }[]; callers: Caller[] }>('allocation_board'); const others = b.callers.filter(c => c.id !== l.assignedToId || l.isTeamPool).sort((x, y) => Number(x.onLeave) - Number(y.onLeave) || x.uncalled - y.uncalled);
    openForm({ title: `Move ${l.clientName || 'this lead'}`, lead: `${l.assignedToId ? `Held by ${personName(l.assignedToName)}` : 'Nobody holds this lead'}. The notes and the next follow-up stay with the lead.`, submit: 'Move lead', done: 'Lead moved.',
      fields: [{ name: 'to', label: 'Give to', type: 'select', required: true, wide: true, options: others.map(c => ({ value: c.id, label: `${personName(c.name)}, ${b.teams.find(t => t.id === c.teamId)?.name ?? 'No team'} (${c.onLeave ? 'on leave' : `${count(c.uncalled)} not called`})` })) }, { name: 'why', label: 'Reason', type: 'textarea', required: true, placeholder: 'On leave, language, missed follow-ups\u2026' }],
      save: v => call('move_lead', { p_lead: l.id, p_to: v.to, p_reason: v.why }) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
/** Writes to the team chat of the person who handles a client, with the client already named. */
export async function messageHandler(employee: string, name: string, about: string) {
  try {
    const team = (await list<{ employee_id: string; team_id: string | null }>('visible_staff', 'employee_id')).find(s => s.employee_id === employee)?.team_id; if (!team) return toast(`${personName(name)} is not in one of your teams.`, { bad: true });
    openForm({ title: `Message ${personName(name)}`, lead: 'Goes to their team chat, so the whole team can read it.', submit: 'Send message', done: 'Message sent.', fields: [{ name: 'b', label: 'Message', type: 'textarea', required: true, value: `${personName(name)}, ${about}` }], save: v => call('send_team_message', { p_team: team, p_body: v.b }) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
