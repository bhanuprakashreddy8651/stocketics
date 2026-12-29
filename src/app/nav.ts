import { Activity, BadgeCheck, BarChart3, Briefcase, CalendarCheck, CalendarDays, ClipboardCheck, Contact, FileText, Gauge, Headset, IndianRupee, Lightbulb, ListChecks, LogOut, MessageSquareWarning, NotebookPen, Settings, Share2, ShieldCheck, UserCog, UserPlus, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { DeskCounts, Role } from './core';

export type ScreenId = 'overview' | 'performance' | 'activity' | 'onboarding' | 'subscribers' | 'leads' | 'allocate' | 'invoices' | 'people' | 'settings' | 'floor' | 'clients' | 'team' | 'calling' | 'my-leads' | 'my-clients' | 'payments' | 'payroll' | 'kyc' | 'research-approval' | 'call-audit' | 'complaints' | 'research' | 'research-performance' | 'notes' | 'employees' | 'attendance' | 'leave' | 'exits' | 'my-leave';
type Badge = (c: DeskCounts) => number;
export const SCREENS: Record<ScreenId, { label: string; icon: LucideIcon; badge?: Badge }> = {
  overview: { label: 'Company overview', icon: Gauge }, performance: { label: 'Performance', icon: BarChart3 }, activity: { label: 'Activity log', icon: Activity },
  onboarding: { label: 'Onboarding desk', icon: UserPlus, badge: c => c.orders.intake + c.orders.activation }, subscribers: { label: 'Subscribers', icon: BadgeCheck }, invoices: { label: 'Invoices', icon: FileText },
  leads: { label: 'Leads', icon: Contact }, allocate: { label: 'Allocate', icon: Share2, badge: c => c.requests }, people: { label: 'People', icon: UserCog }, settings: { label: 'Settings', icon: Settings },
  floor: { label: 'Floor board', icon: Gauge }, clients: { label: 'Clients', icon: Briefcase }, team: { label: 'Team board', icon: Gauge }, calling: { label: 'Calling desk', icon: Headset, badge: c => c.leads.due_today + c.leads.overdue },
  'my-leads': { label: 'My leads', icon: Contact }, 'my-clients': { label: 'My clients', icon: Briefcase, badge: c => c.orders.payment + c.orders.documents },
  payments: { label: 'Payment verification', icon: IndianRupee, badge: c => c.orders.payment_review }, payroll: { label: 'Payroll', icon: Wallet, badge: c => c.salaries },
  kyc: { label: 'KYC and consent', icon: ShieldCheck, badge: c => c.orders.kyc + c.orders.consent }, 'research-approval': { label: 'Research approval', icon: ClipboardCheck, badge: c => c.research }, 'call-audit': { label: 'Call audit', icon: ListChecks }, complaints: { label: 'Complaints', icon: MessageSquareWarning, badge: c => c.complaints },
  research: { label: 'Research calls', icon: Lightbulb }, 'research-performance': { label: 'Research performance', icon: BarChart3 }, notes: { label: 'Market notes', icon: NotebookPen },
  employees: { label: 'Employees', icon: Users }, attendance: { label: 'Attendance', icon: CalendarCheck }, leave: { label: 'Leave requests', icon: CalendarDays, badge: c => c.leave }, exits: { label: 'Exits', icon: LogOut, badge: c => c.exits }, 'my-leave': { label: 'My leave', icon: CalendarDays },
};
export interface NavGroup { title: string; items: ScreenId[] }
const mine: NavGroup = { title: 'Me', items: ['my-leave'] };
/** Each role's menu, in the order of the requirement document. The first item is where they land. */
export const NAV: Record<Role, NavGroup[]> = {
  super_admin: [{ title: 'Company', items: ['overview', 'performance', 'activity'] }, { title: 'Sales', items: ['leads', 'allocate', 'clients'] }, { title: 'Onboarding', items: ['onboarding', 'payments', 'kyc', 'invoices', 'subscribers'] }, { title: 'Research', items: ['research', 'research-approval', 'research-performance', 'notes'] }, { title: 'Quality', items: ['call-audit', 'complaints'] }, { title: 'HR', items: ['employees', 'attendance', 'leave', 'payroll', 'exits'] }, { title: 'Setup', items: ['people', 'settings'] }],
  admin: [{ title: 'Clients', items: ['onboarding', 'subscribers', 'invoices'] }, { title: 'Leads', items: ['leads', 'allocate'] }, { title: 'Setup', items: ['people', 'settings'] }, mine],
  manager: [{ title: 'Today', items: ['floor', 'performance'] }, { title: 'Sales', items: ['allocate', 'leads', 'clients'] }, { title: 'Team', items: ['leave', 'my-leave'] }],
  team_lead: [{ title: 'Today', items: ['team', 'calling'] }, { title: 'Sales', items: ['allocate', 'leads', 'clients'] }, mine],
  employee: [{ title: 'Work', items: ['calling', 'my-leads', 'my-clients'] }, mine],
  finance: [{ title: 'Finance', items: ['payments', 'payroll'] }, mine],
  compliance: [{ title: 'Checks', items: ['kyc', 'research-approval', 'call-audit', 'complaints'] }, mine],
  research: [{ title: 'Research', items: ['research', 'research-performance', 'subscribers', 'notes'] }, mine],
  hr: [{ title: 'People', items: ['employees', 'attendance', 'leave', 'payroll', 'exits'] }, mine],
};
export const allowed = (role: Role) => NAV[role].flatMap(g => g.items);
/** Roles that may look a client up by name or number from the top bar. */
export const CAN_SEARCH: Role[] = ['super_admin', 'admin', 'manager', 'hr'];
