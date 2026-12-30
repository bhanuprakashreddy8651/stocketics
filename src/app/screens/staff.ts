import { invitePerson } from '../../api/peopleAccess';
import { ROLE_NAMES, table, useData, type Role } from '../core';
import { openForm } from '../forms';

export interface Staff { id: string; name: string; email: string | null; phone: string | null; role: string | null; department: string | null; title: string | null; joinDate: string | null; status: string | null; dob: string | null; auth_user_id: string | null; leaveBalance: Record<string, number> | null }
export const STAFF_ROLES = [{ value: 'employee', label: 'BDE / RM' }, { value: 'team_leader', label: 'Team leader' }, { value: 'manager', label: 'Manager' }, { value: 'finance', label: 'Finance' }, { value: 'compliance', label: 'Compliance' }, { value: 'research', label: 'Research' }, { value: 'hr', label: 'HR' }, { value: 'admin', label: 'Admin' }];
export const roleName = (r: string | null) => STAFF_ROLES.find(x => x.value === (r ?? '').toLowerCase().replace(/[ -]+/g, '_'))?.label ?? ROLE_NAMES[r as Role] ?? r ?? '';
export const useStaff = () => useData(() => table<Staff>('employees', 'name', 'id,name,email,phone,role,department,title,joinDate,status,dob,auth_user_id,leaveBalance'), [], 'staff');
export const working = (s: Staff) => s.status !== 'Inactive';
export const inviteStaff = (s: Staff) => openForm({ title: `Invite ${s.name}`, lead: `An email goes to ${s.email} so they can set their own password.`, submit: 'Send invitation', done: 'Invitation sent.', fields: [], save: () => { const r = (s.role ?? '').toLowerCase().replace(/[ -]+/g, '_'); return invitePerson(s.email!, (r === 'team_leader' ? 'team_lead' : r) as Parameters<typeof invitePerson>[1], s.id); } });
