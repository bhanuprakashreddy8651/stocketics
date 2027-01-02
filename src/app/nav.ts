import { Activity, Eye, ClipboardList, HandCoins, KeyRound, MessagesSquare, ScrollText, StickyNote, BadgeCheck, BarChart3, Briefcase, CalendarCheck, CalendarClock, CalendarDays, ChartBarStacked, ChartCandlestick, Contact, Database, FileText, Gauge, Headset, IndianRupee, Landmark, Lightbulb, LogOut, MessageSquareText, MessageSquareWarning, NotebookPen, Quote, ReceiptText, Settings, Share2, ShieldCheck, UserCog, UserPlus, UserRound, Users, UsersRound, Wallet, type LucideIcon } from 'lucide-react';
import { createContext } from 'react';
import type { DeskCounts, Role } from './core';

export type ScreenId = 'home' | 'overview' | 'performance' | 'activity' | 'onboarding' | 'subscribers' | 'leads' | 'allocate' | 'invoices' | 'people' | 'settings' | 'floor' | 'clients' | 'team' | 'calling' | 'my-leads' | 'my-clients' | 'payments' | 'payroll' | 'kyc' | 'complaints' | 'research' | 'research-performance' | 'notes' | 'employees' | 'attendance' | 'leave' | 'exits' | 'my-leave' | 'thoughts' | 'profile' | 'team-performance' | 'expenses' | 'pool' | 'teams' | 'market' | 'daily' | 'advances' | 'chat' | 'notepad' | 'rules' | 'passwords' | 'numbers' | 'follow-ups' | 'messages' | 'sales';
type Badge = (c: DeskCounts) => number;
export const SCREENS: Record<ScreenId, { label: string; icon: LucideIcon; badge?: Badge }> = {
  home: { label: 'Dashboard', icon: Gauge }, overview: { label: 'Dashboard', icon: Gauge }, performance: { label: 'Performance', icon: BarChart3 }, activity: { label: 'Activity log', icon: Activity },
  onboarding: { label: 'Onboarding desk', icon: UserPlus, badge: c => c.orders.intake + c.orders.activation }, subscribers: { label: 'Subscribers', icon: BadgeCheck }, invoices: { label: 'Invoices', icon: FileText },
  leads: { label: 'Leads', icon: Contact }, 'follow-ups': { label: 'Follow-up pool', icon: CalendarClock }, allocate: { label: 'Allocate', icon: Share2, badge: c => c.requests }, people: { label: 'People', icon: UserCog }, settings: { label: 'Settings', icon: Settings },
  floor: { label: 'Dashboard', icon: Gauge }, clients: { label: 'Clients', icon: Briefcase }, team: { label: 'Dashboard', icon: Gauge }, calling: { label: 'Calling desk', icon: Headset, badge: c => c.own_due ?? c.leads.due_today + c.leads.overdue },
  'my-leads': { label: 'My leads', icon: Contact }, 'my-clients': { label: 'My clients', icon: Briefcase, badge: c => c.orders.payment + c.orders.documents + (c.orders.consent_ask ?? 0) + (c.orders.invoice_send ?? 0) },
  payments: { label: 'Payment verification', icon: IndianRupee, badge: c => c.orders.payment_review }, payroll: { label: 'Payroll', icon: Wallet, badge: c => c.salaries },
  kyc: { label: 'KYC and consent', icon: ShieldCheck, badge: c => c.orders.kyc + c.orders.consent }, complaints: { label: 'Complaints', icon: MessageSquareWarning, badge: c => c.complaints },
  research: { label: 'Research calls', icon: Lightbulb }, 'research-performance': { label: 'Research performance', icon: BarChart3 }, notes: { label: 'Market notes', icon: NotebookPen }, messages: { label: 'SMS sent', icon: MessageSquareText },
  employees: { label: 'Employees', icon: Users, badge: c => c.profiles ?? 0 }, attendance: { label: 'Attendance', icon: CalendarCheck }, leave: { label: 'Leave requests', icon: CalendarDays, badge: c => c.leave }, exits: { label: 'Exits', icon: LogOut, badge: c => c.exits }, 'my-leave': { label: 'My leave', icon: CalendarDays }, 'team-performance': { label: 'Team performance', icon: ChartBarStacked }, sales: { label: 'Sales report', icon: Landmark, badge: c => c.more?.incentives ?? 0 }, expenses: { label: 'Expenses', icon: ReceiptText }, pool: { label: 'Lead pool', icon: Database }, teams: { label: 'Teams', icon: UsersRound }, market: { label: 'Live market', icon: ChartCandlestick },
  daily: { label: 'Daily report', icon: ClipboardList }, advances: { label: 'Advances', icon: HandCoins }, chat: { label: 'Team chat', icon: MessagesSquare, badge: c => c.chat ?? 0 }, notepad: { label: 'Notepad', icon: StickyNote }, rules: { label: 'Rules', icon: ScrollText, badge: c => c.rules ?? 0 }, passwords: { label: 'Password requests', icon: KeyRound, badge: c => c.passwords ?? 0 },
  numbers: { label: 'Numbers opened', icon: Eye }, thoughts: { label: 'Thoughts', icon: Quote }, profile: { label: 'My profile', icon: UserRound },
};
/** The screen that is open, so its heading always carries the menu's name and icon. */
export const ScreenContext = createContext<ScreenId | null>(null);
interface NavGroup { title: string; items: ScreenId[] }
const mine: NavGroup = { title: 'Me', items: ['notepad', 'my-leave', 'profile'] };
const caller: NavGroup = { title: 'Me', items: ['chat', 'notepad', 'rules', 'my-leave', 'profile'] };
/** Each role's menu, in the order of the requirement document. The first item is where they land. */
export const NAV: Record<Role, NavGroup[]> = {
  super_admin: [{ title: 'Company', items: ['overview', 'daily', 'sales', 'performance', 'team-performance', 'expenses', 'advances'] }, { title: 'Sales', items: ['leads', 'follow-ups', 'clients', 'subscribers', 'numbers'] }, { title: 'Research', items: ['market', 'messages', 'research-performance'] }, { title: 'Me', items: ['passwords', 'rules', 'notepad', 'profile'] }],
  admin: [{ title: 'Company', items: ['overview', 'daily', 'sales', 'performance', 'team-performance', 'expenses', 'activity'] }, { title: 'Sales', items: ['leads', 'follow-ups', 'allocate', 'clients'] }, { title: 'Onboarding', items: ['onboarding', 'payments', 'kyc', 'invoices', 'subscribers'] }, { title: 'Research', items: ['market', 'research', 'messages', 'research-performance', 'notes'] }, { title: 'People', items: ['employees', 'teams', 'attendance', 'leave', 'payroll', 'advances', 'exits'] }, { title: 'Setup', items: ['people', 'passwords', 'rules', 'settings', 'complaints', 'thoughts'] }, mine],
  manager: [{ title: 'Today', items: ['floor', 'daily', 'sales', 'market', 'team-performance', 'performance'] }, { title: 'Sales', items: ['pool', 'follow-ups', 'allocate', 'leads', 'clients'] }, { title: 'Team', items: ['chat', 'leave', 'advances', 'thoughts'] }, mine],
  senior_team_lead: [{ title: 'Today', items: ['team', 'daily', 'sales', 'market', 'team-performance'] }, { title: 'Sales', items: ['allocate', 'leads', 'follow-ups', 'clients', 'complaints'] }, { title: 'Team', items: ['chat', 'leave'] }, { title: 'Me', items: ['notepad', 'rules', 'my-leave', 'profile'] }],
  team_lead: [{ title: 'Today', items: ['team', 'calling', 'daily', 'sales', 'market', 'team-performance'] }, { title: 'Sales', items: ['allocate', 'leads', 'follow-ups', 'clients', 'complaints'] }, caller],
  employee: [{ title: 'Work', items: ['home', 'calling', 'my-leads', 'follow-ups', 'my-clients', 'sales', 'complaints', 'market'] }, caller],
  finance: [{ title: 'Finance', items: ['home', 'payments', 'kyc', 'invoices', 'payroll'] }, { title: 'Clients', items: ['complaints'] }, mine],
  research: [{ title: 'Research', items: ['home', 'research', 'messages', 'market', 'research-performance', 'subscribers', 'notes'] }, mine],
  hr: [{ title: 'People', items: ['home', 'employees', 'teams', 'attendance', 'leave', 'exits', 'thoughts'] }, { title: 'Money', items: ['payroll', 'advances', 'expenses', 'sales'] }, { title: 'Sales', items: ['pool', 'allocate', 'daily', 'team-performance'] }, mine],
};
export const allowed = (role: Role) => NAV[role].flatMap(g => g.items);
/** Client numbers reach Super admin only. A caller opens one at a time on the calling desk. The database decides this; here it only words the screens. */
export const hidesNumbers = (role: Role) => role !== 'super_admin';
/** Roles that follow the market and the calls Research shares. */
export const SEES_MARKET: Role[] = ['super_admin', 'admin', 'research', 'manager', 'senior_team_lead', 'team_lead', 'employee'];
/** Roles that may look a client up by mobile number from the sidebar. */
export const CAN_SEARCH: Role[] = ['super_admin', 'admin', 'manager', 'hr', 'senior_team_lead', 'team_lead', 'employee'];
/** The number for Super admin, or other words where the database keeps it back. */
export const numberOr = (value: string | null, rest = '') => value === 'Number hidden' ? rest : value ?? rest;
