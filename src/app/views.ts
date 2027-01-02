import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Role } from './core';
import { allowed, type ScreenId } from './nav';
import { newest } from './newest';

type Screen = LazyExoticComponent<ComponentType>;
const files = new Map<Screen, () => Promise<unknown>>();
const from = <M,>(load: () => Promise<M>, name: keyof M): Screen => { const screen = lazy(async () => ({ default: (await newest(load))[name] as ComponentType })); files.set(screen, load); return screen; };
const boards = () => import('./screens/Boards'), leads = () => import('./screens/Leads'), orders = () => import('./screens/Orders'), research = () => import('./screens/Research'), quality = () => import('./screens/Quality'), hr = () => import('./screens/Hr'), setup = () => import('./screens/Setup');
export const VIEWS: Record<ScreenId, Screen> = {
  home: from(() => import('./screens/Home'), 'Home'), overview: from(boards, 'Overview'), performance: from(boards, 'Performance'), floor: from(boards, 'FloorBoard'), team: from(boards, 'TeamBoard'), activity: from(setup, 'ActivityLog'), people: from(setup, 'People'), settings: from(setup, 'Settings'),
  leads: from(leads, 'Leads'), 'my-leads': from(leads, 'MyLeads'), 'follow-ups': from(leads, 'FollowUps'), calling: from(() => import('./screens/Calling'), 'CallingDesk'), allocate: from(() => import('./screens/Allocate'), 'Allocate'),
  onboarding: from(orders, 'OnboardingDesk'), subscribers: from(orders, 'Subscribers'), invoices: from(orders, 'Invoices'), clients: from(orders, 'Clients'), 'my-clients': from(orders, 'MyClients'), payments: from(orders, 'Payments'), kyc: from(orders, 'Kyc'),
  research: from(research, 'ResearchCalls'), 'research-performance': from(research, 'ResearchPerformance'), notes: from(research, 'MarketNotes'), messages: from(() => import('./screens/SendCalls'), 'MessagesSent'), complaints: from(quality, 'Complaints'),
  employees: from(hr, 'Employees'), attendance: from(hr, 'Attendance'), leave: from(hr, 'LeaveRequests'), 'my-leave': from(hr, 'MyLeave'), payroll: from(hr, 'Payroll'), exits: from(hr, 'Exits'),
  'team-performance': from(() => import('./screens/TeamPerformance'), 'TeamPerformance'), expenses: from(() => import('./screens/Expenses'), 'Expenses'), pool: from(() => import('./screens/LeadPool'), 'LeadPool'),
  sales: from(() => import('./screens/SalesReport'), 'SalesReport'), teams: from(() => import('./screens/Teams'), 'Teams'), market: from(() => import('./screens/Market'), 'Market'),
  daily: from(() => import('./screens/DailyReport'), 'DailyReport'), advances: from(() => import('./screens/Advances'), 'Advances'), chat: from(() => import('./screens/Chat'), 'Chat'), notepad: from(() => import('./screens/Notepad'), 'Notepad'), rules: from(() => import('./screens/Rules'), 'Rules'), passwords: from(() => import('./screens/Passwords'), 'Passwords'),
  numbers: from(() => import('./screens/NumberViews'), 'NumberViews'), thoughts: from(() => import('./screens/Thoughts'), 'Thoughts'), profile: from(() => import('./screens/Profile'), 'Profile'),
};

/** Fetches screens before they are opened: first the landing screen, then the rest while nothing else is happening. */
export async function warm(role: Role, all = false) {
  for (const id of all ? allowed(role) : allowed(role).slice(0, 1)) { try { await files.get(VIEWS[id])!(); } catch { return; } }
}
