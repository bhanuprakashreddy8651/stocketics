// Client onboarding. Every change goes through a function in
// supabase/migrations/20270105_client_onboarding.sql, which enforces the order
// of the steps and who may do each one.
import { workflowDatabase } from '../api/staffWorkflows';
import type { UserRole } from '../types';

export type Stage = 'INTAKE_REVIEW' | 'PAYMENT' | 'PAYMENT_REVIEW' | 'DOCUMENTS' | 'MANAGER_REVIEW' | 'ACTIVE' | 'REJECTED';
export type DocumentKind = 'PAYMENT_PROOF' | 'PAN' | 'AADHAAR_FRONT' | 'AADHAAR_BACK' | 'BANK_PROOF' | 'PHOTO' | 'AGREEMENT';

export interface OnboardingCase {
  id: string; source: 'LEAD' | 'SELF' | 'RENEWAL'; stage: Stage; lead_id: string | null; owner_id: string; owner_name: string;
  client_name: string; phone: string; email: string; city: string; state: string; intake_note: string; duplicate_note: string;
  service_name: string | null; tenure_months: number | null; amount: number | null; payment_mode: string | null; utr: string | null;
  payment_date: string | null; payment_verified_by: string | null; payment_verified_at: string | null;
  father_name: string; dob: string | null; address: string; pan: string | null; aadhaar_last4: string | null;
  bank_name: string; account_last4: string | null; ifsc: string | null;
  kra_status: string | null; kra_reference: string | null; reviewed_by: string | null; return_note: string | null;
  start_date: string | null; end_date: string | null; client_id: string | null; created_at: string; updated_at: string;
}
export interface OnboardingDocument { id: string; kind: DocumentKind; path: string; file_name: string; created_at: string }
export interface OnboardingEvent { id: number; actor_name: string; action: string; note: string; created_at: string }

export const STAGES: { id: Stage; label: string; waiting: string }[] = [
  { id: 'INTAKE_REVIEW', label: 'Admin check', waiting: 'Waiting for an administrator to check this new client' },
  { id: 'PAYMENT', label: 'Payment', waiting: 'Waiting for payment details' },
  { id: 'PAYMENT_REVIEW', label: 'Accounts check', waiting: 'Waiting for accounts to verify the payment' },
  { id: 'DOCUMENTS', label: 'Documents', waiting: 'Waiting for the client\u2019s documents' },
  { id: 'MANAGER_REVIEW', label: 'KYC check', waiting: 'Waiting for a manager or HR to check KYC and KRA' },
  { id: 'ACTIVE', label: 'Active', waiting: 'Active client' },
];
export const DOCUMENTS: { kind: DocumentKind; label: string; required: boolean }[] = [
  { kind: 'PAN', label: 'PAN card', required: true },
  { kind: 'AADHAAR_FRONT', label: 'Aadhaar front', required: true },
  { kind: 'AADHAAR_BACK', label: 'Aadhaar back', required: true },
  { kind: 'BANK_PROOF', label: 'Cancelled cheque or bank statement', required: true },
  { kind: 'PHOTO', label: 'Client photo', required: false },
  { kind: 'AGREEMENT', label: 'Signed agreement', required: false },
];
export const documentLabel = (kind: DocumentKind) => kind === 'PAYMENT_PROOF' ? 'Payment proof' : DOCUMENTS.find(d => d.kind === kind)?.label ?? kind;

/** Whether this person has the next step on a case. */
export function needsMe(row: OnboardingCase, role: UserRole, employeeId: string) {
  const mine = row.owner_id === employeeId;
  if (row.stage === 'PAYMENT' || row.stage === 'DOCUMENTS') return mine;
  if (mine) return false;
  if (row.stage === 'INTAKE_REVIEW' || row.stage === 'PAYMENT_REVIEW') return role === 'admin';
  return row.stage === 'MANAGER_REVIEW' && (role === 'manager' || role === 'hr');
}

function check(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (['PGRST202', 'PGRST205', '42P01'].includes(error.code ?? '')) throw new Error('Client onboarding is not switched on in the database yet.');
  throw new Error(error.message);
}
async function call<T = void>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await workflowDatabase().rpc(name, args);
  check(error);
  return data as T;
}

export async function loadCases(): Promise<OnboardingCase[]> {
  const { data, error } = await workflowDatabase().from('onboarding_cases').select('*').order('updated_at', { ascending: false }).limit(1000);
  check(error);
  return (data ?? []) as OnboardingCase[];
}
export async function loadCaseFiles(caseId: string) {
  const db = workflowDatabase();
  const [documents, events] = await Promise.all([
    db.from('onboarding_documents').select('id,kind,path,file_name,created_at').eq('case_id', caseId).eq('current', true),
    db.from('onboarding_events').select('id,actor_name,action,note,created_at').eq('case_id', caseId).order('id', { ascending: false }).limit(50),
  ]);
  check(documents.error); check(events.error);
  return { documents: (documents.data ?? []) as OnboardingDocument[], events: (events.data ?? []) as OnboardingEvent[] };
}

const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
export async function uploadDocument(caseId: string, kind: DocumentKind, file: File) {
  const extension = TYPES[file.type];
  if (!extension) throw new Error('Choose a PDF, JPG or PNG file.');
  if (file.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB. Choose a smaller one.');
  const path = `${caseId}/${kind}/${crypto.randomUUID()}.${extension}`;
  const { error } = await workflowDatabase().storage.from('client-documents').upload(path, file, { contentType: file.type });
  if (error) throw new Error(/bucket not found/i.test(error.message) ? 'Document storage is not switched on in the database yet.' : `Upload failed: ${error.message}`);
  await call('add_onboarding_document', { p_case: caseId, p_kind: kind, p_path: path, p_file_name: file.name });
}
/** A private link that stops working after two minutes. */
export async function documentLink(path: string) {
  const { data, error } = await workflowDatabase().storage.from('client-documents').createSignedUrl(path, 120);
  if (error) throw new Error('This file could not be opened.');
  return data.signedUrl;
}

export const startOnboarding = (leadId: string) => call<string>('start_onboarding', { p_lead_id: leadId });
export const addNewClient = (v: { name: string; phone: string; email: string; city: string; note: string }) =>
  call<string>('add_new_client', { p_name: v.name, p_phone: v.phone, p_email: v.email, p_city: v.city, p_note: v.note });
export const reviewNewClient = (id: string, approve: boolean, note: string) => call('review_new_client', { p_case: id, p_approve: approve, p_note: note });
export const submitPayment = (id: string, v: { service: string; months: number; amount: number; mode: string; utr: string; date: string }) =>
  call('submit_onboarding_payment', { p_case: id, p_service: v.service, p_months: v.months, p_amount: v.amount, p_mode: v.mode, p_utr: v.utr, p_date: v.date });
export const reviewPayment = (id: string, decision: 'VERIFY' | 'RETURN' | 'REJECT', note: string) => call('review_onboarding_payment', { p_case: id, p_decision: decision, p_note: note });
export const saveDetails = (id: string, details: Record<string, string>) => call('save_onboarding_details', { p_case: id, p_details: details });
export const submitCase = (id: string) => call('submit_onboarding_case', { p_case: id });
export const reviewCase = (id: string, v: { decision: 'APPROVE' | 'RETURN' | 'REJECT'; kycOk: boolean; kraStatus: string; kraReference: string; note: string }) =>
  call('review_onboarding_case', { p_case: id, p_decision: v.decision, p_kyc_ok: v.kycOk, p_kra_status: v.kraStatus, p_kra_reference: v.kraReference, p_note: v.note });
export const startRenewal = (id: string) => call<string>('start_renewal', { p_case: id });

/** Lets other screens open a particular case after switching to the onboarding page. */
const OPEN_KEY = 'crm:open-onboarding-case';
export const rememberCase = (id: string) => sessionStorage.setItem(OPEN_KEY, id);
export function takeRememberedCase() {
  const id = sessionStorage.getItem(OPEN_KEY);
  sessionStorage.removeItem(OPEN_KEY);
  return id;
}
