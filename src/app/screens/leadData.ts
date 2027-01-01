import { leadLanguages } from '../../utils/leadLanguages';
import { call, day } from '../core';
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
export const askForLeads = () => openForm({ title: 'Ask for more leads', lead: 'Your team leader, manager and HR see this straight away. The first one to answer decides.', submit: 'Send request', done: 'Request sent.', fields: [{ name: 'language', label: 'Language', type: 'select', options: leadLanguages, required: true }, { name: 'n', label: 'How many leads', type: 'number', min: 1, max: 500, step: '1', required: true, value: 50 }], save: v => call('request_leads', { p_language: v.language, p_count: Number(v.n) }) });
export const editLead = (l: Lead) => openForm({ title: `Edit ${l.clientName || 'lead'}`, submit: 'Save changes', done: 'Lead updated.', fields: [{ name: 'name', label: 'Name', required: true, value: l.clientName }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true, value: l.phone }, { name: 'language', label: 'Language', type: 'select', options: leadLanguages, required: true, value: l.language }, { name: 'city', label: 'City', value: l.city }, { name: 'email', label: 'Email', type: 'email', value: l.email }],
  save: v => call('update_lead', { p_id: l.id, p_name: v.name, p_phone: v.phone, p_language: v.language, p_city: v.city, p_email: v.email }) });
