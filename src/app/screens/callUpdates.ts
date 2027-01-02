import { call, count, errorText, toast } from '../core';
import { openForm } from '../forms';

interface Receiver { id: string; name: string; plan: string; ends: string; owner: string; reachable: boolean; status: 'Sent' | 'Failed' | null; error: string | null; sent_at: string | null }
export interface SendView { body: string; clients: Receiver[]; updates: { kind: string; body: string; left: number }[] | null }

export const people = (n: number) => `${count(n)} client${n === 1 ? '' : 's'}`;

/** Tells the clients who got a call what happened to it. */
export async function sendUpdate(id: string, symbol: string) {
  try {
    const left = ((await call<SendView>('call_send_view', { p_id: id })).updates ?? []).filter(u => u.left > 0);
    if (!left.length) { toast('Everyone who got this call already has its updates.'); return; }
    openForm({ title: `Update clients on ${symbol}`, lead: 'Goes to everyone who got the call. Test mode: no real SMS goes out.', submit: 'Send update', done: n => `Test update saved for ${people(n)}.`, fields: [{ name: 'k', label: 'What happened', type: 'select', wide: true, required: true, options: left.map(u => ({ value: u.kind, label: u.kind === 'Closed' ? 'The call is closed' : u.kind })), value: left.length === 1 ? left[0].kind : '', helpFor: v => { const u = left.find(x => x.kind === v.k); return u ? `${u.body} (${people(u.left)})` : ''; } }], save: v => call<number>('send_call_update', { p_id: id, p_kind: v.k }) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
