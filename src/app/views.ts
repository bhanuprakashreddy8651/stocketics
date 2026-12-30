import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Role } from './core';
import { allowed, type ScreenId } from './nav';

type Screen = LazyExoticComponent<ComponentType>;
// After a new version is published, an open tab can ask for a screen file that no longer exists. Reload once to get the new version.
const RELOADED = 'crm:reloaded-at';
async function newest<M>(load: () => Promise<M>): Promise<M> {
  try { return await load(); } catch (reason) {
    await new Promise(r => setTimeout(r, 1500));
    let last = Date.now(); try { last = Number(sessionStorage.getItem(RELOADED)) || 0; } catch { /* without storage a reload could repeat forever */ }
    if (Date.now() - last < 30000) throw reason;
    sessionStorage.setItem(RELOADED, String(Date.now())); window.location.reload(); return new Promise<M>(() => {});
  }
}
const files = new Map<Screen, () => Promise<unknown>>();
const from = <M,>(load: () => Promise<M>, name: keyof M): Screen => { const screen = lazy(async () => ({ default: (await newest(load))[name] as ComponentType })); files.set(screen, load); return screen; };
const boards = () => import('./screens/Boards'), leads = () => import('./screens/Leads'), orders = () => import('./screens/Orders'), research = () => import('./screens/Research'), quality = () => import('./screens/Quality'), hr = () => import('./screens/Hr'), setup = () => import('./screens/Setup');
export const VIEWS: Record<ScreenId, Screen> = {
  overview: from(boards, 'Overview'), performance: from(boards, 'Performance'), floor: from(boards, 'FloorBoard'), team: from(boards, 'TeamBoard'), activity: from(setup, 'ActivityLog'), people: from(setup, 'People'), settings: from(setup, 'Settings'),
  leads: from(leads, 'Leads'), 'my-leads': from(leads, 'MyLeads'), calling: from(() => import('./screens/Calling'), 'CallingDesk'), allocate: from(() => import('./screens/Allocate'), 'Allocate'),
  onboarding: from(orders, 'OnboardingDesk'), subscribers: from(orders, 'Subscribers'), invoices: from(orders, 'Invoices'), clients: from(orders, 'Clients'), 'my-clients': from(orders, 'MyClients'), payments: from(orders, 'Payments'), kyc: from(orders, 'Kyc'),
  research: from(research, 'ResearchCalls'), 'research-performance': from(research, 'ResearchPerformance'), notes: from(research, 'MarketNotes'), complaints: from(quality, 'Complaints'),
  employees: from(hr, 'Employees'), attendance: from(hr, 'Attendance'), leave: from(hr, 'LeaveRequests'), 'my-leave': from(hr, 'MyLeave'), payroll: from(hr, 'Payroll'), exits: from(hr, 'Exits'),
  thoughts: from(() => import('./screens/Thoughts'), 'Thoughts'), profile: from(() => import('./screens/Profile'), 'Profile'),
};

/** Fetches screens before they are opened: first the landing screen, then the rest while nothing else is happening. */
export async function warm(role: Role, all = false) {
  for (const id of all ? allowed(role) : allowed(role).slice(0, 1)) { try { await files.get(VIEWS[id])!(); } catch { return; } }
}
