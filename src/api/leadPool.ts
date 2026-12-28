// Lead pool, automatic assignment, lead requests and client 360 lookups.
// Every change goes through a database function in
// supabase/migrations/20261228_lead_pool_assignment.sql; the browser never
// assigns leads itself.
import { supabase } from './supabase';

export const POOL_MIGRATION = '20261228_lead_pool_assignment';

export interface PoolTotals {
  unassigned: number;
  assignedFresh: number;
  assignedToday: number;
  recycledToday: number;
  pendingRequests: number;
  totalLeads: number;
}
export interface PoolLanguageRow { language: string; unassigned: number; assignedFresh: number }
export interface PoolRangeRow { label: string; unassigned: number }
export interface PoolAgent {
  employeeId: string;
  name: string;
  role: 'employee' | 'team_lead';
  languages: string[];
  status: string;
  paused: boolean;
  target: number;
  openFresh: number;
  assignedToday: number;
  eligible: boolean;
  ineligibleReason: string | null;
  teamName: string | null;
  teamHeadName: string | null;
}
export interface AssignmentSettings {
  fresh_target: number;
  recycle_days: number;
  auto_enabled: boolean;
  include_team_leads: boolean;
  updated_at: string;
}
export interface PoolBatch {
  id: string; fileName: string; source: string; uploadedBy: string;
  totalRows: number; imported: number; skipped: number; createdAt: string;
}
export interface PoolSummary {
  totals: PoolTotals;
  byLanguage: PoolLanguageRow[];
  bySource: PoolRangeRow[];
  byBracket: PoolRangeRow[];
  byAge: PoolRangeRow[];
  agents: PoolAgent[];
  settings: AssignmentSettings;
  recentBatches: PoolBatch[];
}

export type LeadRequestStatus = 'PENDING' | 'FULFILLED' | 'PARTIAL' | 'REJECTED' | 'CANCELLED';
export interface LeadRequest {
  id: string;
  requester_user: string;
  requester_employee: string;
  requester_name: string;
  requester_role: string;
  language: string | null;
  quantity: number;
  note: string;
  status: LeadRequestStatus;
  fulfilled_count: number;
  decided_by_name: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface ImportRow {
  clientName?: string; phone: string; email?: string; city?: string; language?: string;
  source?: string; serviceType?: string; investmentBracket?: string; description?: string;
}
export interface SkipReason { row: number; phone: string; name: string; reason: string }
export interface ImportResult {
  batchId: string;
  imported: number;
  skipped: number;
  skipReport: SkipReason[];
  assignment: { assigned: number; byAgent: Record<string, number>; unassignedRemaining: number } | null;
}

export interface Client360Lead {
  id: string; clientName: string; phone: string; email: string; city: string; language: string | null;
  source: string; status: string; response: string; serviceType: string; investmentBracket: string;
  expectedRevenue: number; createdAt: string; updatedAt: string; assignedAt: string | null;
  lastActivityAt: string | null; poolStatus: string; callbackDate: string | null; callbackTime: string | null;
  description: string | null; kycStatus: string | null; isDND: boolean;
  owner: { id: string; name: string; title: string | null; role: string | null; phone: string | null; email: string | null; status: string | null } | null;
  team: { teamName: string; teamHeadId: string | null; teamHeadName: string | null } | null;
  history: { timestamp?: string; response?: string; status?: string; description?: string; employeeName?: string; byName?: string }[];
  assignments: { reason: string; from: string | null; to: string | null; at: string }[];
}
export interface Client360Record {
  clientCode: string | null; clientName: string | null; mobile: string | null; email: string | null;
  city: string | null; state: string | null; serviceName: string | null; startDate: string | null; endDate: string | null;
  ownerName: string | null; generatorName: string | null; status: string | null; response: string | null;
  trialStatus: string | null; kycStatus: string | null;
  invoices: { invoiceNo?: string; amount?: number | string; date?: string; status?: string; service?: string }[];
}
export interface Client360Payment {
  id: string; date: string | null; amount: number | null; status: string | null; bank: string | null;
  utrNumber: string | null; servicePackage: string | null; ownerName: string | null; verifiedBy: string | null;
  verifiedDate: string | null; invoiceCreated: boolean | null; clientStatus: string | null; description: string | null;
}
export interface Client360 {
  query: string;
  leads: Client360Lead[];
  clients: Client360Record[];
  payments: Client360Payment[];
  kyc: { customerName: string; status: string; kraStatus: string | null; panMasked: string | null; submittedAt: string | null; approvedAt: string | null; verifiedBy: string | null; riskProfile: string | null; rejectionReason: string | null }[];
  calls: { timestamp: string; employeeName: string; direction: string; durationSeconds: number; disposition: string; notes: string }[];
}

function db() {
  if (!supabase) throw new Error('The database is not configured.');
  return supabase;
}

function fail(error: { code?: string; message: string }): never {
  if (error.code === 'PGRST202' || error.code === '42883' || error.code === 'PGRST205' || error.code === '42P01') {
    throw new Error(`The lead pool is not set up in the database yet. Apply the ${POOL_MIGRATION} migration.`);
  }
  throw new Error(error.message);
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args);
  if (error) fail(error);
  return data as T;
}

export const loadPoolSummary = () => rpc<PoolSummary>('lead_pool_summary');
export const runAssignment = () => rpc<{ assigned: number; byAgent: Record<string, number>; unassignedRemaining: number }>('assign_pool_leads');
export const recycleLeads = () => rpc<{ recycled: number }>('recycle_pool_leads');
export const loadLanguageOptions = () => rpc<{ language: string; available: number }[]>('pool_language_options');
export const loadSkipReport = (batchId: string) => rpc<SkipReason[]>('lead_batch_report', { p_batch_id: batchId });
export const lookupClient = (query: string) => rpc<Client360>('client_360', { p_query: query });

export const saveAssignmentSettings = (s: Pick<AssignmentSettings, 'fresh_target' | 'recycle_days' | 'auto_enabled' | 'include_team_leads'>) =>
  rpc<AssignmentSettings>('update_assignment_settings', {
    p_fresh_target: s.fresh_target, p_recycle_days: s.recycle_days,
    p_auto_enabled: s.auto_enabled, p_include_team_leads: s.include_team_leads,
  });
export const setAgentAssignment = (employeeId: string, paused: boolean, targetOverride: number | null) =>
  rpc('set_agent_assignment', { p_employee_id: employeeId, p_paused: paused, p_target_override: targetOverride });
export const setEmployeeLanguages = (employeeId: string, languages: string[]) =>
  rpc<string[]>('set_employee_languages', { p_employee_id: employeeId, p_languages: languages });

export const requestLeads = (quantity: number, language: string | null, note: string) =>
  rpc<LeadRequest>('request_leads', { p_quantity: quantity, p_language: language, p_note: note });
export const cancelLeadRequest = (id: string) => rpc<LeadRequest>('cancel_lead_request', { p_request_id: id });
export const decideLeadRequest = (id: string, action: 'fulfill' | 'reject', quantity: number | null, note: string) =>
  rpc<{ status: LeadRequestStatus; assigned: number }>('decide_lead_request', {
    p_request_id: id, p_action: action, p_quantity: quantity, p_note: note,
  });

export async function listLeadRequests(scope: 'pending' | 'recent' | 'mine', limit = 50): Promise<LeadRequest[]> {
  let query = db().from('lead_requests').select('*').order('created_at', { ascending: false }).limit(limit);
  if (scope === 'pending') query = query.eq('status', 'PENDING');
  const { data, error } = await query;
  if (error) fail(error);
  return (data ?? []) as LeadRequest[];
}

/** Uploads rows in chunks of 1,000; auto-assignment runs once, after the last chunk. */
export async function importLeads(fileName: string, source: string, language: string | null, rows: ImportRow[],
  onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const size = 1000;
  let batchId: string | null = null;
  const total: ImportResult = { batchId: '', imported: 0, skipped: 0, skipReport: [], assignment: null };
  for (let start = 0; start < rows.length; start += size) {
    const chunk = rows.slice(start, start + size);
    const last = start + size >= rows.length;
    const part: ImportResult = await rpc<ImportResult>('import_lead_batch', {
      p_file_name: fileName, p_source: source, p_language: language, p_rows: chunk,
      p_batch_id: batchId, p_row_offset: start, p_finalize: last,
    });
    batchId = part.batchId;
    total.batchId = part.batchId;
    total.imported += part.imported;
    total.skipped += part.skipped;
    total.skipReport.push(...part.skipReport);
    if (last) total.assignment = part.assignment;
    onProgress?.(Math.min(start + size, rows.length), rows.length);
  }
  return total;
}

/** Realtime feed of lead_requests rows the signed-in user is allowed to read. */
export function subscribeToLeadRequests(onChange: (event: 'INSERT' | 'UPDATE' | 'DELETE', row: LeadRequest) => void) {
  if (!supabase) return () => {};
  const channel = supabase.channel(`lead-requests-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_requests' }, payload => {
      const row = (payload.new && Object.keys(payload.new).length ? payload.new : payload.old) as LeadRequest;
      onChange(payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE', row);
    })
    .subscribe();
  return () => { void supabase?.removeChannel(channel); };
}

export const LANGUAGE_CHOICES = ['Hindi', 'English', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Gujarati', 'Bengali', 'Punjabi', 'Odia'];

export function requestStatusLabel(status: LeadRequestStatus) {
  return { PENDING: 'Waiting for approval', FULFILLED: 'Leads assigned', PARTIAL: 'Partly assigned', REJECTED: 'Rejected', CANCELLED: 'Cancelled' }[status];
}
export function requestBadge(status: LeadRequestStatus) {
  return { PENDING: 'badge-leave', FULFILLED: 'badge-active', PARTIAL: 'badge-remote', REJECTED: 'badge-danger', CANCELLED: 'badge-inactive' }[status];
}
export function timeAgo(iso: string | null | undefined) {
  if (!iso) return '';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
