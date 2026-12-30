import { invitePerson } from '../../api/peopleAccess';
import { leadLanguages } from '../../utils/leadLanguages';
import { call, ROLE_NAMES, table, useData, type Role } from '../core';
import { openForm, type FieldSpec, type Values } from '../forms';

export interface Staff { id: string; name: string; email: string | null; phone: string | null; role: string | null; department: string | null; title: string | null; joinDate: string | null; status: string | null; dob: string | null; auth_user_id: string | null; leaveBalance: Record<string, number> | null; languages: string[] }
export const STAFF_ROLES = [{ value: 'employee', label: 'BDE / RM' }, { value: 'team_leader', label: 'Team leader' }, { value: 'manager', label: 'Manager' }, { value: 'finance', label: 'Finance' }, { value: 'compliance', label: 'Compliance' }, { value: 'research', label: 'Research' }, { value: 'hr', label: 'HR' }, { value: 'admin', label: 'Admin' }];
export const roleName = (r: string | null) => STAFF_ROLES.find(x => x.value === (r ?? '').toLowerCase().replace(/[ -]+/g, '_'))?.label ?? ROLE_NAMES[r as Role] ?? r ?? '';
export const useStaff = () => useData(async () => {
  const [staff, spoken] = await Promise.all([table<Omit<Staff, 'languages'>>('employees', 'name', 'id,name,email,phone,role,department,title,joinDate,status,dob,auth_user_id,leaveBalance'), call<{ employee_id: string; languages: string[] }[]>('staff_languages')]);
  const by = new Map(spoken.map(x => [x.employee_id, x.languages])); return staff.map(s => ({ ...s, languages: by.get(s.id) ?? [] }));
}, [], 'staff');
export const working = (s: Staff) => s.status !== 'Inactive';
const roleKey = (r: string | null) => { const k = (r ?? '').toLowerCase().replace(/[ -]+/g, '_'); return k === 'team_lead' ? 'team_leader' : k; };
/** BDE / RM and team leaders make calls, so they need languages to be given leads. */
export const calls = (role: string | null) => ['employee', 'team_leader'].includes(roleKey(role));
export const languageField = (value: string[] = [], show?: (v: Values) => boolean): FieldSpec => ({ name: 'languages', label: 'Calling languages', type: 'languages', options: leadLanguages, value, required: true, show, help: 'Choose one or more. Automatic allocation only gives leads in these languages.' });
export const saveLanguages = (id: string, languages: string[]) => call('set_staff_languages', { p_employee: id, p_languages: languages });
export const editLanguages = (s: Staff) => openForm({ title: `Languages for ${s.name}`, submit: 'Save', done: 'Languages saved.', fields: [languageField(s.languages)], save: v => saveLanguages(s.id, v.languages) });
export const inviteStaff = (s: Staff) => openForm({
  title: `Invite ${s.name}`, lead: `An email goes to ${s.email} so they can set their own password.`, submit: 'Send invitation', done: 'Invitation sent.', fields: calls(s.role) ? [languageField(s.languages)] : [],
  save: async v => { if (calls(s.role)) await saveLanguages(s.id, v.languages); const r = roleKey(s.role); return invitePerson(s.email!, (r === 'team_leader' ? 'team_lead' : r) as Parameters<typeof invitePerson>[1], s.id); },
});
