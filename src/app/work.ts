import { addDays, call, count, db, isoDay, readAll, table, type DeskCounts, type Role } from './core';
import { allowed, SCREENS, type ScreenId } from './nav';

/** One thing for this person to do: how many are waiting, and in a few words what to do about them. */
export interface Work { label: string; hint: string; value?: number; to: string }

const attendance = (c: DeskCounts): Work => ({ label: 'Attendance to mark', hint: 'Mark who is here today', value: c.more?.unmarked, to: 'attendance' });
const requests = (c: DeskCounts, hint = 'Give more leads to those who asked'): Work => ({ label: 'Lead requests', hint, value: c.requests, to: 'allocate' });
const leave = (c: DeskCounts): Work => ({ label: 'Leave requests', hint: 'Approve or decline them', value: c.leave, to: 'leave' });
const missed = (c: DeskCounts, to: string, hint: string): Work => ({ label: 'Missed follow-ups', hint, value: c.leads.overdue, to });
const profiles = (c: DeskCounts): Work => ({ label: 'Profile changes', hint: 'Check what the employee asked to change', value: c.profiles, to: 'employees' });
const exits = (c: DeskCounts): Work => ({ label: 'Exits to complete', hint: 'Finish the leaving steps', value: c.exits, to: 'exits' });
const incentives = (c: DeskCounts): Work => ({ label: 'Incentives to check', hint: 'Verify them so they join the salary', value: c.more?.incentives, to: 'sales' });
const complaints = (c: DeskCounts): Work => ({ label: 'Open complaints', hint: 'Answer and close them', value: c.complaints, to: 'complaints' });

const team = (c: DeskCounts): Work[] => [missed(c, 'leads/overdue', 'Ask your callers to ring these clients'), { label: 'Follow-ups due today', hint: 'Clients expecting a call today', value: c.leads.due_today, to: 'leads/today' }, { label: 'Your own calls', hint: 'Clients waiting for a call from you', value: c.own_due, to: 'calling' }, requests(c, 'Share leads from your team pool'), { label: 'Orders sent back', hint: 'Help your caller correct them', value: c.orders.returned, to: 'clients' }, { label: 'Leads not called yet', hint: 'See who is holding them', value: c.leads.uncalled, to: 'leads/uncalled' }];
const seniorTeam = (c: DeskCounts): Work[] => [missed(c, 'leads/overdue', 'Move them, or ask the caller to ring'), { label: 'New clients to check', hint: 'Accept them or send them back', value: c.orders.intake, to: 'clients/check' }, requests(c, 'Answer your team leaders and callers'), { label: 'Orders sent back', hint: 'Help the caller correct them', value: c.orders.returned, to: 'clients/back' }, { label: 'Follow-ups due today', hint: 'Clients expecting a call today', value: c.leads.due_today, to: 'leads/today' }, { label: 'Leads not called yet', hint: 'See who is holding them', value: c.leads.uncalled, to: 'leads/uncalled' }];
/** Each role's own work, the most urgent first. */
const WORK: Record<Role, (c: DeskCounts) => Work[]> = {
  super_admin: c => [missed(c, 'daily', 'See which teams are behind'), { label: 'Subscriptions ending soon', hint: 'Within the next 30 days', value: c.subscribers.expiring, to: 'subscribers' }],
  admin: c => [{ label: 'New clients to check', hint: 'Accept them or send them back', value: c.orders.intake, to: 'onboarding' }, { label: 'Clients to activate', hint: 'Start their subscription', value: c.orders.activation, to: 'onboarding' }, incentives(c), { label: 'Password requests', hint: 'Allow or refuse them', value: c.passwords, to: 'passwords' }, requests(c), leave(c), profiles(c), complaints(c), exits(c)],
  manager: c => [requests(c), leave(c), incentives(c), missed(c, 'leads/overdue', 'Ask your callers to ring these clients')],
  senior_team_lead: seniorTeam, team_lead: team,
  employee: c => [missed(c, 'calling/overdue', 'Call these clients first'), { label: 'Follow-ups due today', hint: 'They asked you to call back today', value: c.leads.due_today, to: 'calling/today' }, { label: 'Orders sent back', hint: 'Correct them and send them again', value: c.orders.returned, to: 'my-clients' }, { label: 'Payment details to add', hint: 'Enter how the client paid', value: c.orders.payment, to: 'my-clients' }, { label: 'PAN cards to collect', hint: 'Upload each client\u2019s PAN card', value: c.orders.documents, to: 'my-clients' }, { label: 'Terms to get agreed', hint: 'Send the terms and upload the client\u2019s reply', value: c.orders.consent_ask, to: 'my-clients' }, { label: 'Invoices to send', hint: 'Send the client their invoice, then record it', value: c.orders.invoice_send, to: 'my-clients' }, { label: 'New leads to call', hint: 'Start with the oldest', value: c.leads.uncalled, to: 'calling/new' }],
  finance: c => [{ label: 'Payments to verify', hint: 'Match them with the bank', value: c.orders.payment_review, to: 'payments' }, { label: 'KYC to check', hint: 'Check the PAN card and details', value: c.orders.kyc, to: 'kyc' }, { label: 'Consent to check', hint: 'Check the client\u2019s reply to the terms', value: c.orders.consent, to: 'kyc' }, { label: 'Salaries to pay', hint: 'Pay them and mark them paid', value: c.salaries, to: 'payroll' }, complaints(c)],
  research: c => [{ label: 'Calls to send', hint: 'Send them to your active clients', value: c.more?.ready, to: 'research' }, { label: 'Open calls to follow', hint: 'Close each one at its target or stop loss', value: c.more?.live, to: 'market/calls' }],
  hr: c => [attendance(c), leave(c), { label: 'Employees to invite', hint: 'Send them their login', value: c.more?.uninvited, to: 'employees' }, profiles(c), exits(c), { label: 'Birth dates missing', hint: 'Add them so birthdays are wished', value: c.more?.undated, to: 'employees' }],
};
const opens = (role: Role) => (w: Work) => allowed(role).includes(w.to.split('/')[0] as ScreenId);
/** The work waiting for this role now. Undefined until the figures arrive; a finished queue leaves the list. */
export const workFor = (role: Role, c: DeskCounts | null) => c ? WORK[role](c).filter(w => w.value).filter(opens(role)) : undefined;
/** What colleagues sent, kept apart from the work. */
export const messagesFor = (role: Role, c: DeskCounts | null) => c ? [{ label: 'Unread chat messages', hint: 'From your team', value: c.chat, to: 'chat' }, { label: 'Rules to read', hint: 'New or changed company rules', value: c.rules, to: 'rules' }].filter(w => w.value).filter(opens(role)) : [];
const ELSEWHERE: Partial<Record<ScreenId, string>> = { payments: 'Finance verifies these', kyc: 'Finance checks these', payroll: 'Finance pays these', passwords: 'Admin decides these', leave: 'HR or the manager decides these', complaints: 'Help your client and close them', allocate: 'Callers asked for more leads' };
/** Counts on this person's screens that are not their own work. The bell is the only place counts show, so none may be left out. */
export const alsoWaiting = (role: Role, c: DeskCounts | null): Work[] => { if (!c) return []; const listed = new Set([...WORK[role](c), ...messagesFor(role, c)].map(w => w.to.split('/')[0]));
  return allowed(role).filter(id => SCREENS[id].badge && !listed.has(id) && !['chat', 'rules'].includes(id)).map(id => ({ label: SCREENS[id].label, hint: ELSEWHERE[id] ?? 'Open to see them', value: SCREENS[id].badge!(c), to: id })).filter(w => w.value); };
export const spoken = (role: Role, n: number) => `${count(n)} ${n === 1 ? 'thing' : 'things'} to ${role === 'super_admin' ? 'check' : 'do'}`;

/** Figures only some roles work from. A failure leaves them out and never hides the rest. */
export async function moreCounts(role: Role): Promise<DeskCounts['more']> {
  if (role === 'research') { const rows = await table<{ status: string }>('research_calls', 'created_at', 'id,status,created_at'); const has = (s: string) => rows.filter(r => r.status === s).length; return { ready: has('Ready'), live: has('Shared') }; }
  if (role === 'admin' || role === 'manager') return { incentives: await call<number>('incentives_to_check') };
  if (role !== 'hr') return undefined;
  const today = isoDay();
  const [staff, marks] = await Promise.all([table<{ id: string; status: string | null; dob: string | null; auth_user_id: string | null }>('employees', 'name', 'id,name,status,dob,auth_user_id'), readAll<{ employeeId: string }>((a, b) => db().from('attendance').select('employeeId').gte('date', today).lt('date', addDays(today, 1)).order('id').range(a, b))]);
  const people = staff.filter(s => s.status !== 'Inactive'), marked = new Set(marks.map(m => m.employeeId));
  return { unmarked: people.filter(p => !marked.has(p.id)).length, uninvited: people.filter(p => !p.auth_user_id).length, undated: people.filter(p => !/\d{2}-\d{2}$/.test(p.dob ?? '')).length };
}
