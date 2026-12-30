import { Activity, BadgeCheck, BarChart3, Briefcase, CalendarCheck, CalendarDays, Contact, FileText, Gauge, Headset, IndianRupee, Lightbulb, LogOut, MessageSquareWarning, NotebookPen, Quote, Settings, Share2, ShieldCheck, UserCog, UserPlus, UserRound, Users, Wallet, type LucideIcon } from 'lucide-react';
import type { DeskCounts, Role } from './core';

export type ScreenId = 'overview' | 'performance' | 'activity' | 'onboarding' | 'subscribers' | 'leads' | 'allocate' | 'invoices' | 'people' | 'settings' | 'floor' | 'clients' | 'team' | 'calling' | 'my-leads' | 'my-clients' | 'payments' | 'payroll' | 'kyc' | 'complaints' | 'research' | 'research-performance' | 'notes' | 'employees' | 'attendance' | 'leave' | 'exits' | 'my-leave' | 'thoughts' | 'profile';
type Badge = (c: DeskCounts) => number;
export const SCREENS: Record<ScreenId, { label: string; icon: LucideIcon; badge?: Badge }> = {
  overview: { label: 'Company overview', icon: Gauge }, performance: { label: 'Performance', icon: BarChart3 }, activity: { label: 'Activity log', icon: Activity },
  onboarding: { label: 'Onboarding desk', icon: UserPlus, badge: c => c.orders.intake + c.orders.activation }, subscribers: { label: 'Subscribers', icon: BadgeCheck }, invoices: { label: 'Invoices', icon: FileText },
  leads: { label: 'Leads', icon: Contact }, allocate: { label: 'Allocate', icon: Share2, badge: c => c.requests }, people: { label: 'People', icon: UserCog }, settings: { label: 'Settings', icon: Settings },
  floor: { label: 'Floor board', icon: Gauge }, clients: { label: 'Clients', icon: Briefcase }, team: { label: 'Team board', icon: Gauge }, calling: { label: 'Calling desk', icon: Headset, badge: c => c.leads.due_today + c.leads.overdue },
  'my-leads': { label: 'My leads', icon: Contact }, 'my-clients': { label: 'My clients', icon: Briefcase, badge: c => c.orders.payment + c.orders.documents },
  payments: { label: 'Payment verification', icon: IndianRupee, badge: c => c.orders.payment_review }, payroll: { label: 'Payroll', icon: Wallet, badge: c => c.salaries },
  kyc: { label: 'KYC and consent', icon: ShieldCheck, badge: c => c.orders.kyc + c.orders.consent }, complaints: { label: 'Complaints', icon: MessageSquareWarning, badge: c => c.complaints },
  research: { label: 'Research calls', icon: Lightbulb }, 'research-performance': { label: 'Research performance', icon: BarChart3 }, notes: { label: 'Market notes', icon: NotebookPen },
  employees: { label: 'Employees', icon: Users }, attendance: { label: 'Attendance', icon: CalendarCheck }, leave: { label: 'Leave requests', icon: CalendarDays, badge: c => c.leave }, exits: { label: 'Exits', icon: LogOut, badge: c => c.exits }, 'my-leave': { label: 'My leave', icon: CalendarDays }, thoughts: { label: 'Thoughts', icon: Quote }, profile: { label: 'My profile', icon: UserRound },
};
export interface NavGroup { title: string; items: ScreenId[] }
const mine: NavGroup = { title: 'Me', items: ['my-leave', 'profile'] };
/** Each role's menu, in the order of the requirement document. The first item is where they land. */
export const NAV: Record<Role, NavGroup[]> = {
  super_admin: [{ title: 'Company', items: ['overview', 'performance', 'activity'] }, { title: 'Sales', items: ['leads', 'allocate', 'clients'] }, { title: 'Onboarding', items: ['onboarding', 'payments', 'kyc', 'invoices', 'subscribers'] }, { title: 'Research', items: ['research', 'research-performance', 'notes'] }, { title: 'Quality', items: ['complaints'] }, { title: 'HR', items: ['employees', 'attendance', 'leave', 'payroll', 'exits'] }, { title: 'Setup', items: ['people', 'settings', 'thoughts'] }, { title: 'Me', items: ['profile'] }],
  admin: [{ title: 'Clients', items: ['onboarding', 'subscribers', 'invoices'] }, { title: 'Leads', items: ['leads', 'allocate'] }, { title: 'Setup', items: ['people', 'settings', 'thoughts'] }, mine],
  manager: [{ title: 'Today', items: ['floor', 'performance'] }, { title: 'Sales', items: ['allocate', 'leads', 'clients'] }, { title: 'Team', items: ['leave', 'thoughts'] }, mine],
  team_lead: [{ title: 'Today', items: ['team', 'calling'] }, { title: 'Sales', items: ['allocate', 'leads', 'clients'] }, mine],
  employee: [{ title: 'Work', items: ['calling', 'my-leads', 'my-clients'] }, mine],
  finance: [{ title: 'Finance', items: ['payments', 'payroll'] }, mine],
  compliance: [{ title: 'Checks', items: ['kyc', 'complaints'] }, mine],
  research: [{ title: 'Research', items: ['research', 'research-performance', 'subscribers', 'notes'] }, mine],
  hr: [{ title: 'People', items: ['employees', 'attendance', 'leave', 'payroll', 'exits', 'thoughts'] }, mine],
};
export const allowed = (role: Role) => NAV[role].flatMap(g => g.items);
/** Roles that may look a client up by name or number from the top bar. */
export const CAN_SEARCH: Role[] = ['super_admin', 'admin', 'manager', 'hr', 'team_lead', 'employee'];
