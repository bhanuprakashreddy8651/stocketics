import { money } from '../core';

export interface ClientCall { id: string; name: string; phone: string; stage: 'PAYMENT' | 'DOCUMENTS' | 'CONSENT' | 'ACTIVATION' | 'ACTIVE'; plan: string | null; amount: number | null; city: string; note: string; end_date: string | null; last_call: string | null; last_note: string | null; since: string }
export const clientStep = (c: ClientCall) => c.stage === 'PAYMENT' ? c.note ? 'Payment to correct' : 'Payment to collect' : c.stage === 'DOCUMENTS' ? 'PAN card to collect' : c.stage === 'CONSENT' ? c.note ? 'Consent to correct' : 'Consent to collect' : c.stage === 'ACTIVATION' ? 'Invoice to send' : 'Renewal to ask for';
export const planOf = (c: ClientCall) => [c.plan, c.amount ? money(c.amount) : ''].filter(Boolean).join(', ');
