import { addNewClient } from '../../onboarding/onboardingApi';
import { call, DASH, day, money, toast } from '../core';
import { openForm } from '../forms';
import { numberOr } from '../nav';

export type Stage = 'INTAKE_REVIEW' | 'PAYMENT' | 'PAYMENT_REVIEW' | 'DOCUMENTS' | 'MANAGER_REVIEW' | 'CONSENT' | 'ACTIVATION' | 'ACTIVE' | 'REJECTED';
export interface Order {
  id: string; source: 'LEAD' | 'SELF' | 'RENEWAL'; stage: Stage; owner_id: string; owner_name: string; client_name: string; phone: string; email: string; city: string; state: string; intake_note: string; duplicate_note: string;
  service_name: string | null; tenure_months: number | null; amount: number | null; payment_mode: string | null; utr: string | null; payment_date: string | null; payment_verified_by: string | null; payment_verified_at: string | null;
  father_name: string; dob: string | null; address: string; pan: string | null; kra_status: string | null; kra_reference: string | null; reviewed_by: string | null; reviewed_at: string | null; return_note: string | null;
  kyc_status: string; consent_status: string; terms_version: string | null; consent_sent_at: string | null; consented_at: string | null; consent_evidence: string | null; consent_recorded_by: string | null; consent_verified_by?: string | null; invoice_no: string | null; invoice_sent_at: string | null; invoice_delivered_at?: string | null; invoice_delivered_by?: string | null; invoice_delivered_how?: string | null; activated_by: string | null;
  start_date: string | null; end_date: string | null; client_id: string | null; created_at: string; updated_at: string;
}

export function printInvoice(o: Order) {
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the invoice.', { bad: true }); return; } const d = w.document; d.title = `Invoice ${o.invoice_no}`;
  const el = (tag: string, text: string, style = '') => { const n = d.createElement(tag); n.textContent = text; n.setAttribute('style', style); d.body.append(n); return n; };
  d.body.setAttribute('style', 'font:15px/1.6 system-ui,sans-serif;color:#0f172a;max-width:680px;margin:48px auto;padding:0 24px'); el('h1', 'Stocketics', 'font-size:24px;margin:0;color:#172554'); el('p', `Invoice ${o.invoice_no}, ${day(o.invoice_sent_at)}`, 'margin:0 0 32px;color:#64748b'); el('p', `Billed to: ${o.client_name}`, 'margin:0;font-weight:600'); el('p', [numberOr(o.phone), o.email].filter(Boolean).join(', '), 'margin:0 0 24px');
  const t = d.createElement('table'); t.setAttribute('style', 'width:100%;border-collapse:collapse'); for (const [a, b] of [['Plan', o.service_name], ['Tenure', `${o.tenure_months} months`], ['Paid by', o.payment_mode], ['Payment reference', o.utr], ['Payment date', day(o.payment_date)], ['Amount received', money(o.amount)]]) { const r = t.insertRow(); for (const x of [a, b]) { const c = r.insertCell(); c.textContent = x ?? DASH; c.setAttribute('style', 'padding:10px 0;border-bottom:1px solid #e2e8f0'); } r.cells[1].style.textAlign = 'right'; } d.body.append(t);
  const b = el('button', 'Print or save as PDF', 'margin-top:32px;padding:10px 16px'); b.onclick = () => { b.hidden = true; w.print(); b.hidden = false; };
}
/** A caller passes on what a client reported. Finance answers it, and the caller follows it under Complaints. */
export const raiseComplaint = (orders: Order[]) => openForm({ title: 'Raise a complaint', lead: orders.length === 1 ? `For ${orders[0].client_name}. Finance will handle it.` : 'Finance will handle it. You can follow the answer here.', submit: 'Send to Finance', done: 'Sent to Finance. Follow it under Complaints.', fields: [...(orders.length === 1 ? [] : [{ name: 'c', label: 'Client', type: 'select' as const, required: true, wide: true, options: orders.map(o => ({ value: o.id, label: `${o.client_name}${o.service_name ? `, ${o.service_name}` : ''}` })) }]), { name: 's', label: 'What it is about', required: true, wide: true }, { name: 'd', label: 'What the client said', type: 'textarea', required: true }], save: v => call('raise_complaint', { p_case: orders.length === 1 ? orders[0].id : v.c, p_subject: v.s, p_details: v.d }) });
export const addClient = () => openForm({ title: 'Add a client', lead: 'For clients you found yourself, not from a CRM lead. A senior team leader or Admin checks them first.', submit: 'Send to be checked', done: 'Sent to be checked.', fields: [{ name: 'name', label: 'Client name', required: true }, { name: 'phone', label: 'Mobile number', type: 'tel', required: true }, { name: 'email', label: 'Email', type: 'email' }, { name: 'city', label: 'City' }, { name: 'note', label: 'How you know them', type: 'textarea' }], save: v => addNewClient(v as Parameters<typeof addNewClient>[0]) });
