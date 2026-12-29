import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { databaseError, decodeRecord, encodeRecord, PORTAL_COLUMNS, type PortalTable } from './databaseRecords';
import type {
  AdvisoryLead,
  ActiveClientRecordDetailed,
  CallLogRecord,
  ConfirmedPaymentRecord,
  Employee,
  KYCRecord,
  LeaveRequest,
} from '../types';
import type { UserRole } from '../types';
import { PASSWORD_SETUP_PATH, readPasswordSetupLink } from './passwordSetup';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

function validConfiguration(): boolean {
  try {
    const url = new URL(SUPABASE_URL);
    if (SUPABASE_ANON_KEY.startsWith('eyJ')) {
      const payload = JSON.parse(atob(SUPABASE_ANON_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.role === 'service_role') return false;
    }
    return ['https:', 'http:'].includes(url.protocol) && Boolean(SUPABASE_ANON_KEY) && !SUPABASE_ANON_KEY.startsWith('sb_secret_');
  } catch { return false; }
}

export const isSupabaseConfigured = validConfiguration();

const setupLink = typeof window !== 'undefined' ? readPasswordSetupLink(new URL(window.location.href)) : null;

// Bound requests so an interrupted connection cannot leave a save hanging forever.
export async function databaseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const retryable = method === 'GET' || method === 'HEAD';
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(15000);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    try {
      const response = await fetch(input, { ...init, signal });
      if (!retryable || attempt >= 1 || ![502, 503, 504].includes(response.status)) return response;
      await response.body?.cancel();
    } catch (error) {
      if (!retryable || attempt >= 1 || init?.signal?.aborted) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
}

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: databaseFetch },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;

function requireClient(): SupabaseClient {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.');
  }
  return supabase;
}

let setupSession: Promise<Session> | undefined;

export function completePasswordSetupLink(): Promise<Session> | undefined {
  if (!setupLink) return undefined;
  setupSession ??= (async () => {
    window.history.replaceState(null, '', PASSWORD_SETUP_PATH);
    const auth = requireClient().auth;
    const link = setupLink;
    if (link.kind === 'invalid') throw new Error('Invalid password setup link');
    const { data, error } = link.kind === 'session'
      ? await auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
      : link.kind === 'otp'
        ? await auth.verifyOtp({ token_hash: link.tokenHash, type: link.type })
        : await auth.exchangeCodeForSession(link.code);
    if (error || !data.session) throw new Error('Invalid password setup link');
    return data.session;
  })();
  return setupSession;
}

export interface PortalIdentity {
  userId: string;
  employeeId: string | null;
  displayName: string;
  role: UserRole;
  accessRevision: string;
}

export async function updatePortalDisplayName(userId: string, displayName: string) {
  const { error } = await requireClient().from('profiles').update({ display_name: displayName })
    .eq('id', userId).select('id').single();
  if (error) throw databaseError('profiles', error);
}

export async function signInWithPassword(email: string, password: string): Promise<Session> {
  const { data, error } = await requireClient().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session) throw new Error('Authentication did not return a session.');
  return data.session;
}

export async function recordAuthenticatedLogin(): Promise<void> {
  const { error } = await requireClient().rpc('record_auth_login');
  if (error) throw databaseError('audit_logs', error);
}

export async function getPortalIdentity(userId: string): Promise<PortalIdentity> {
  const client = requireClient();
  const [{ data: profile, error: profileError }, { data: roleRows, error: roleError }] = await Promise.all([
    client.from('profiles').select('employee_id,display_name,access_disabled_at,updated_at').eq('id', userId).single(),
    client.from('user_roles').select('role').eq('user_id', userId),
  ]);
  if (profileError) throw databaseError('profiles', profileError);
  if (roleError) throw databaseError('user_roles', roleError);
  if (profile.access_disabled_at) throw new Error('Your CRM access has been deactivated. Contact your administrator.');
  const roles = (roleRows || []).map(row => String(row.role));
  const priority = ['super_admin', 'admin', 'senior_hr', 'hr', 'manager', 'team_lead', 'employee'];
  const assigned = priority.find(role => roles.includes(role));
  if (!assigned) throw new Error('No supported portal role is assigned. Contact your administrator.');
  const role: UserRole = assigned === 'super_admin' ? 'admin' : assigned === 'senior_hr' ? 'hr' : assigned === 'team_lead' ? 'team_leader' : assigned as UserRole;
  return {
    userId,
    employeeId: profile.employee_id || null,
    displayName: profile.display_name || '',
    role,
    accessRevision: profile.updated_at,
  };
}

export async function signOutFromSupabase(): Promise<void> {
  // This device only: signing out here must not close the same person's CRM on another device.
  const { error } = await requireClient().auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function requestPasswordReset(email: string, redirectTo: string): Promise<void> {
  const { error } = await requireClient().auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw error;
}

export async function updateSupabasePassword(password: string): Promise<void> {
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw error;
}

export function onSupabaseAuthChange(callback: (session: Session | null, event: AuthChangeEvent) => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => callback(session, event));
  return () => data.subscription.unsubscribe();
}

export function restoreSupabaseSession(): Promise<Session | null> {
  return requireClient().auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    return data.session;
  });
}

export async function checkSupabaseHealth(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.from('employees').select('id', { head: true, count: 'exact' }).limit(1);
    return !error;
  } catch {
    return false;
  }
}

export async function checkSupabaseSchema(): Promise<string[]> {
  if (!supabase) return ['Supabase is not configured.'];
  const checks = await Promise.all(Object.entries(PORTAL_COLUMNS).map(async ([table, columns]) => {
    const fields = columns.split(' ');
    const check = (names: string[]) => requireClient().from(table).select(names.join(','), { head: true }).limit(1);
    let { error } = await check(fields);
    if (table === 'leads' && error && ['42703', 'PGRST204'].includes(error.code) && /\bstate\b/i.test(error.message)) {
      ({ error } = await check(fields.filter(field => field !== 'state')));
    }
    return error ? databaseError(table, error).message : null;
  }));
  return checks.filter((message): message is string => message !== null);
}

async function listTable<T>(table: PortalTable, orderBy?: { column: string; ascending?: boolean }, signal?: AbortSignal): Promise<T[]> {
  const client = requireClient();
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    let query = client.from(table).select('*');
    if (orderBy) query = query.order(orderBy.column, { ascending: orderBy.ascending ?? false });
    query = query.order('id', { ascending: true });
    const { data, error } = await (signal ? query.abortSignal(signal) : query).range(offset, offset + pageSize - 1);
    if (error) throw databaseError(table, error);
    rows.push(...(data || []).map(row => decodeRecord(table, row) as T));
    if (!data || data.length < pageSize) return rows;
  }
}

async function insertRow<T>(table: PortalTable, payload: Partial<T>): Promise<T> {
  const client = requireClient();
  const record = encodeRecord(table, payload as Record<string, unknown>);
  // Client-generated IDs make a retry safe after an ambiguous network failure.
  if (!record.id) record.id = crypto.randomUUID();
  const { data, error } = await client.from(table).upsert(record, { onConflict: 'id' }).select('*').single();
  if (error) throw databaseError(table, error);
  return decodeRecord(table, data) as T;
}

async function updateRow<T>(table: PortalTable, id: string, payload: Partial<T>): Promise<T> {
  const client = requireClient();
  const { data, error } = await client
    .from(table)
    .update({ ...encodeRecord(table, payload as Record<string, unknown>), updated: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw databaseError(table, error);
  return decodeRecord(table, data) as T;
}

const clientRecordId = (id: string) => `portal-client-${id}`;

async function getClients(signal?: AbortSignal): Promise<ActiveClientRecordDetailed[]> {
  const rows: ActiveClientRecordDetailed[] = [];
  for (let offset = 0; ; offset += 500) {
    const query = requireClient().from('crm_clients').select('id,data')
      .like('id', 'portal-client-%').order('id').range(offset, offset + 499);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error) throw databaseError('crm_clients', error);
    for (const row of data || []) {
      if (!row.data?.id || clientRecordId(row.data.id) !== row.id) throw new Error('crm_clients: invalid portal client record');
      rows.push(row.data as ActiveClientRecordDetailed);
    }
    if (!data || data.length < 500) return rows;
  }
}

async function saveClient(row: ActiveClientRecordDetailed, patch?: Partial<ActiveClientRecordDetailed>): Promise<ActiveClientRecordDetailed> {
  const client = requireClient();
  const id = clientRecordId(row.id);
  if (!patch) {
    const { error } = await client.from('crm_clients').upsert({ id, data: row, version: 1 }, { onConflict: 'id' });
    if (error) throw databaseError('crm_clients', error);
    return row;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: existing, error: readError } = await client.from('crm_clients').select('data,version').eq('id', id).single();
    if (readError) throw databaseError('crm_clients', readError);
    const merged = { ...existing.data, ...patch, id: row.id };
    const { data, error } = await client.from('crm_clients')
      .update({ data: merged, version: existing.version + 1, updated: new Date().toISOString() })
      .eq('id', id).eq('version', existing.version).select('data').maybeSingle();
    if (error) throw databaseError('crm_clients', error);
    if (data) return data.data as ActiveClientRecordDetailed;
  }
  throw new Error('Client changed in another session. Refresh and retry.');
}

export const supabaseApi = {
  getClients,
  createClient: (data: ActiveClientRecordDetailed) => saveClient(data),
  updateClient: (data: ActiveClientRecordDetailed, patch: Partial<ActiveClientRecordDetailed>) => saveClient(data, patch),
  // Employees
  getEmployees: (signal?: AbortSignal) => listTable<Employee>('employees', undefined, signal),
  createEmployee: (data: Partial<Employee>) => insertRow<Employee>('employees', data),
  updateEmployee: (id: string, data: Partial<Employee>) => updateRow<Employee>('employees', id, data),

  // Leaves
  getLeaves: (signal?: AbortSignal) => listTable<LeaveRequest>('leaves', { column: 'appliedAt', ascending: false }, signal),
  createLeave: (data: Partial<LeaveRequest>) => insertRow<LeaveRequest>('leaves', data),
  updateLeave: (id: string, data: Partial<LeaveRequest>) => updateRow<LeaveRequest>('leaves', id, data),


  // Advisory Leads
  getLeads: (signal?: AbortSignal) => listTable<AdvisoryLead>('leads', { column: 'created', ascending: false }, signal),
  createLead: (data: Partial<AdvisoryLead>) => insertRow<AdvisoryLead>('leads', data),
  updateLead: (id: string, data: Partial<AdvisoryLead>) => updateRow<AdvisoryLead>('leads', id, data),

  // Confirmed Payments
  getConfirmedPayments: (signal?: AbortSignal) => listTable<ConfirmedPaymentRecord>('confirmed_payments', { column: 'date', ascending: false }, signal),
  createConfirmedPayment: (data: Partial<ConfirmedPaymentRecord>) => insertRow<ConfirmedPaymentRecord>('confirmed_payments', data),
  updateConfirmedPayment: (id: string, data: Partial<ConfirmedPaymentRecord>) => updateRow<ConfirmedPaymentRecord>('confirmed_payments', id, data),

  // KYC
  getKYCRecords: (signal?: AbortSignal) => listTable<KYCRecord>('kyc_records', { column: 'submittedAt', ascending: false }, signal),
  createKYCRecord: (data: Partial<KYCRecord>) => insertRow<KYCRecord>('kyc_records', data),
  updateKYCRecord: (id: string, data: Partial<KYCRecord>) => updateRow<KYCRecord>('kyc_records', id, data),

  // Call Logs
  getCallLogs: (signal?: AbortSignal) => listTable<CallLogRecord>('call_logs', { column: 'timestamp', ascending: false }, signal),
  createCallLog: (data: Partial<CallLogRecord>) => insertRow<CallLogRecord>('call_logs', data),
  updateCallLog: (id: string, data: Partial<CallLogRecord>) => updateRow<CallLogRecord>('call_logs', id, data),
};

export interface RealtimeCallbacks {
  onLeaveChange: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: LeaveRequest) => void;
  onLeadChange: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: AdvisoryLead) => void;
  onEmployeeChange?: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: Employee) => void;
  onKYCChange?: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: KYCRecord) => void;
  onPaymentChange?: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: ConfirmedPaymentRecord) => void;
  onCallLogChange?: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: CallLogRecord) => void;
  onClientChange?: (action: 'INSERT' | 'UPDATE' | 'DELETE', record: ActiveClientRecordDetailed) => void;
  onStatus?: (status: string) => void;
  onReady?: () => void;
}

export function subscribeToSupabaseChanges(callbacks: RealtimeCallbacks): () => void {
  if (!supabase) return () => {};
  const channel = supabase.channel(`apex-portal-${crypto.randomUUID()}`);
  let replicationReady = false;
  channel.on('system', {}, payload => {
    if (replicationReady || payload.extension !== 'postgres_changes' || payload.status !== 'ok') return;
    replicationReady = true;
    callbacks.onReady?.();
  });
  const listeners = {
    leaves: callbacks.onLeaveChange, leads: callbacks.onLeadChange,
    employees: callbacks.onEmployeeChange,
    kyc_records: callbacks.onKYCChange, confirmed_payments: callbacks.onPaymentChange,
    call_logs: callbacks.onCallLogChange,
  };
  for (const [table, listener] of Object.entries(listeners)) {
    if (!listener) continue;
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, payload => {
      const raw = payload.eventType === 'DELETE' ? payload.old : payload.new;
      if (!raw?.id) return;
      const record = decodeRecord(table as PortalTable, raw);
      // The listener and record type are paired by table above.
      (listener as (action: 'INSERT' | 'UPDATE' | 'DELETE', record: unknown) => void)(payload.eventType, record);
    });
  }
  if (callbacks.onClientChange) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'crm_clients' }, payload => {
    const raw = payload.eventType === 'DELETE' ? payload.old : payload.new;
    if (typeof raw.id !== 'string' || !raw.id.startsWith('portal-client-')) return;
    const record = payload.eventType === 'DELETE' ? { id: raw.id.slice('portal-client-'.length) } : raw.data;
    if (record?.id) callbacks.onClientChange?.(payload.eventType, record as ActiveClientRecordDetailed);
  });
  channel.subscribe(status => {
    if (status !== 'SUBSCRIBED') replicationReady = false;
    callbacks.onStatus?.(status);
  });

  return () => {
    void supabase?.removeChannel(channel);
  };
}
