import { leadLanguages } from '../../utils/leadLanguages';
import { call, count, day, errorText, toast } from '../core';
import { openForm } from '../forms';

export interface Lead {
  id: string; clientName: string; phone: string; email: string | null; city: string | null; state: string | null; language: string | null; source: string | null; crm_status: string; assignedToId: string | null; assignedToName: string | null; teamLeaderName: string | null; isTeamPool: boolean;
  assignedAt: string | null; lastContactDate: string | null; callbackDate: string | null; callbackTime: string | null; description: string | null; created: string;
}
export const LEAD_COLUMNS = 'id,clientName,phone,email,city,state,language,source,crm_status,assignedToId,assignedToName,teamLeaderName,isTeamPool,assignedAt,lastContactDate,callbackDate,callbackTime,description,created';
export const LEAD_STATUSES = ['New', 'Not reachable', 'Call back', 'Interested', 'Follow-up', 'Payment pending', 'Converted', 'Not interested', 'Invalid', 'Do not call'];
export const followUp = (l: Pick<Lead, 'callbackDate' | 'callbackTime'>) => l.callbackDate ? `${day(l.callbackDate)}${l.callbackTime ? `, ${l.callbackTime}` : ''}` : '';
export const addLead = () => openForm({ title: 'Add a lead', submit: 'Add lead', done: 'Lead added to the unassigned pool.', fields: [{ name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true }, { name: 'language', label: 'Language', type: 'select', options: leadLanguages, required: true, help: 'Decides which callers can receive it.' }, { name: 'city', label: 'City' }, { name: 'source', label: 'Source' }],
  save: v => call('add_lead', { p_name: v.name, p_phone: v.phone, p_language: v.language, p_city: v.city, p_source: v.source }) });
/** Asks for a number of leads in each language. The ones the caller works in come straight from the pool. */
export async function askForLeads() {
  try {
    const mine = await call<{ auto: boolean; native: string; languages: string[]; ready: Record<string, number> }>('my_lead_languages'); const first = leadLanguages.includes(mine.native) ? mine.native : mine.languages.find(l => leadLanguages.includes(l));
    openForm({ title: 'Ask for more leads', lead: mine.auto && !mine.languages.length ? 'HR has not set your languages yet, so a leader answers this request. Ask HR to add them and leads will come by themselves.' : mine.auto ? 'Leads in your languages are given at once. If the pool runs short, the rest come by themselves after the next upload.' : 'Your team leaders, manager and HR see this straight away. The first one to answer decides.', submit: 'Get leads', done: (r: { asked: number; given: number }) => r.given === r.asked ? `${count(r.given)} leads are yours. Start calling.` : r.given ? `${count(r.given)} leads are yours. ${count(r.asked - r.given)} more will follow.` : 'Request sent.',
      fields: [{ name: 'want', label: 'Languages', type: 'amounts', options: leadLanguages, required: true, min: 1, max: 500, value: first ? { [first]: '50' } : {}, help: 'Choose one or more, then type how many leads you need in each.',
        hint: l => { const n = mine.ready[l] ?? 0; const pool = n ? `${count(n)} ready in the pool` : 'None in the pool now'; return `${pool}${mine.auto && mine.languages.length && !mine.languages.includes(l) ? '. A leader decides' : ''}`; } }],
      save: v => call('request_leads', { p_wanted: Object.fromEntries(Object.entries(v.want as Record<string, string>).map(([l, n]) => [l, Number(n)])) }) });
  } catch (e) { toast(errorText(e), { bad: true }); }
}
export const editLead = (l: Lead) => openForm({ title: `Edit ${l.clientName || 'lead'}`, submit: 'Save changes', done: 'Lead updated.', fields: [{ name: 'name', label: 'Name', required: true, value: l.clientName }, { name: 'phone', label: 'New mobile number', type: 'tel', help: 'Leave empty to keep the saved number.' }, { name: 'language', label: 'Language', type: 'select', options: l.language && !leadLanguages.includes(l.language) ? [...leadLanguages, l.language] : leadLanguages, required: true, value: l.language }, { name: 'city', label: 'City', value: l.city }, { name: 'email', label: 'Email', type: 'email', value: l.email }],
  save: v => call('update_lead', { p_id: l.id, p_name: v.name, p_phone: v.phone, p_language: v.language, p_city: v.city, p_email: v.email }) });
