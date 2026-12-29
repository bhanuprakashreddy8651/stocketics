// Manager / HR client lookup. Uses the client_360 function added by
// supabase/migrations/20270104_client_lookup.sql, which checks the caller's role.
import { workflowDatabase } from './staffWorkflows';

export interface LookupLead {
  id: string; phoneKey: string; clientName: string; phone: string; email: string | null; city: string | null;
  state: string | null; language: string | null; source: string | null; status: string | null; response: string | null;
  serviceType: string | null; investmentBracket: string | null; createdAt: string | null; assignedAt: string | null;
  lastContactDate: string | null; callbackDate: string | null; callbackTime: string | null; isDND: boolean;
  owner: { id: string; name: string; title: string | null; role: string | null; status: string | null } | null;
  team: { teamName: string; teamHeadId: string | null; teamHeadName: string | null } | null;
  history: { timestamp?: string; response?: string; status?: string; description?: string; employeeName?: string; byName?: string }[];
}
export interface LookupClientRecord {
  phoneKey: string; clientCode: string | null; clientName: string | null; mobile: string | null; email: string | null;
  city: string | null; state: string | null; serviceName: string | null; startDate: string | null; endDate: string | null;
  ownerName: string | null; generatorName: string | null; status: string | null; response: string | null; kycStatus: string | null;
  invoices: { invoiceNo?: string; products?: string; paidAmt?: number; paymentDate?: string; approveDate?: string; status?: string; bankName?: string }[];
}
export interface LookupPayment {
  id: string; clientName: string | null; phoneKey: string; leadId: string | null; date: string | null; amount: number | null;
  status: string | null; bank: string | null; utrNumber: string | null; servicePackage: string | null;
  verifiedBy: string | null; verifiedDate: string | null;
}
export interface LookupKyc { phoneKey: string; status: string | null; kraStatus: string | null; panMasked: string | null }
export interface LookupCall { phoneKey: string; timestamp: string | null; employeeName: string | null; direction: string | null; durationSeconds: number | null; disposition: string | null; notes: string | null }
export interface LookupResult {
  query: string; leads: LookupLead[]; clients: LookupClientRecord[]; payments: LookupPayment[]; kyc: LookupKyc[]; calls: LookupCall[];
}

/** One person: everything found under the same mobile number. */
export interface LookupPerson {
  key: string; name: string; phone: string;
  leads: LookupLead[]; clients: LookupClientRecord[]; payments: LookupPayment[]; kyc: LookupKyc[]; calls: LookupCall[];
}

export async function lookupClient(query: string): Promise<LookupResult> {
  const { data, error } = await workflowDatabase().rpc('client_360', { p_query: query });
  if (error) {
    if (error.code === 'PGRST202') throw new Error('Client search is not switched on in the database yet.');
    throw new Error(error.message);
  }
  return data as LookupResult;
}

export function groupByPerson(result: LookupResult): LookupPerson[] {
  const people = new Map<string, LookupPerson>();
  const phoneOfLead = new Map(result.leads.map(lead => [lead.id, lead.phoneKey || lead.id]));
  const person = (key: string, name: string | null, phone: string | null) => {
    let found = people.get(key);
    if (!found) {
      found = { key, name: name || 'Unnamed client', phone: phone || '', leads: [], clients: [], payments: [], kyc: [], calls: [] };
      people.set(key, found);
    }
    return found;
  };
  for (const lead of result.leads) person(lead.phoneKey || lead.id, lead.clientName, lead.phone).leads.push(lead);
  for (const client of result.clients) person(client.phoneKey || `client-${client.clientCode}`, client.clientName, client.mobile).clients.push(client);
  for (const payment of result.payments) {
    const key = (payment.leadId && phoneOfLead.get(payment.leadId)) || payment.phoneKey || `payment-${payment.id}`;
    person(key, payment.clientName, payment.phoneKey).payments.push(payment);
  }
  for (const row of result.kyc) people.get(row.phoneKey)?.kyc.push(row);
  for (const row of result.calls) people.get(row.phoneKey)?.calls.push(row);
  return [...people.values()];
}
