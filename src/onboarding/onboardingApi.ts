// Client files and new clients. Every change goes through a database function that checks who may do it.
import { workflowDatabase } from '../api/staffWorkflows';

export type DocumentKind = 'PAYMENT_PROOF' | 'PAN';
export interface OnboardingDocument { id: string; kind: DocumentKind; path: string; file_name: string; created_at: string }
export interface OnboardingEvent { id: number; actor_name: string; action: string; note: string; created_at: string }

export const DOCUMENTS: { kind: DocumentKind; label: string; required: boolean }[] = [
  { kind: 'PAN', label: 'PAN card', required: true },
];
export const documentLabel = (kind: DocumentKind) => kind === 'PAYMENT_PROOF' ? 'Payment proof' : DOCUMENTS.find(d => d.kind === kind)?.label ?? kind;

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

export const addNewClient = (v: { name: string; phone: string; email: string; city: string; note: string }) =>
  call<string>('add_new_client', { p_name: v.name, p_phone: v.phone, p_email: v.email, p_city: v.city, p_note: v.note });
