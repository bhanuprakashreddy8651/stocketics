import { CalendarDays, Languages, LogOut, Mail, Pencil, Trash2 } from 'lucide-react';
import { day, personName, useMe } from '../core';
import { deleteRecord } from '../records';
import { Avatar, Dialog, Facts, Status } from '../ui';
import { birthdayText, editBirthday } from './birthdays';
import { calls, canInvite, editEmployee, editLanguages, inviteStaff, preferred, roleName, startExit, working, type Staff } from './staff';
import { StaffDetails } from './StaffDetails';

export const PersonCell = ({ s, under }: { s: Staff; under?: string | null }) => <span className="person"><Avatar name={personName(s.name)} /><span><strong>{personName(s.name)}</strong><small>{under ?? s.email}</small></span></span>;

/** Everything about one employee, and everything HR can do for them. */
export function EmployeeCard({ s, onClose }: { s: Staff; onClose: () => void }) {
  const me = useMe(); const here = working(s); const leave = s.leaveBalance;
  const gone = me.role === 'admin' && !s.auth_user_id && <button className="btn sm danger" style={{ justifySelf: 'start' }} onClick={() => deleteRecord('Employee', s.id, s.name)}><Trash2 size={14} />Delete</button>;
  return <Dialog kind="drawer" title={personName(s.name)} lead={[roleName(s.role), s.department].filter(Boolean).join(', ')} onClose={onClose}><div className="dlg-body stack">
    {here && <div className="row emp-acts">{canInvite(me.role, s) && <button className="btn primary sm" onClick={() => inviteStaff(s)}><Mail size={15} />Send invitation</button>}<button className="btn sm" onClick={() => editEmployee(s)}><Pencil size={14} />Edit details</button><button className="btn sm" onClick={() => editBirthday(s)}><CalendarDays size={15} />Date of birth</button>{calls(s.role) && <button className="btn sm" onClick={() => editLanguages(s)}><Languages size={15} />Languages</button>}{s.id !== me.employeeId && <button className="btn sm" onClick={() => startExit(s)}><LogOut size={14} />Start exit</button>}{gone}</div>}{!here && gone}
    <section><h3>Work</h3><Facts items={[['Status', <Status key="s" value={s.status} />], ['Login', s.auth_user_id ? 'Has a login' : 'Not invited yet'], ['Work email', s.email], ['Mobile number', s.phone], ['Job title', s.title], ['Joined', s.joinDate ? day(s.joinDate) : ''], ['Birthday', birthdayText(s.dob)], ...(calls(s.role) ? [['Native language', s.native === 'Other' ? 'Another language' : s.native], ['Preferred languages', preferred(s).join(', ')]] as [string, string][] : []), ['Leave left', leave ? `${leave.paid ?? 0} paid, ${leave.sick ?? 0} sick, ${leave.comp ?? 0} comp off` : '']]} /></section>
    <StaffDetails employee={s.id} /></div></Dialog>;
}
