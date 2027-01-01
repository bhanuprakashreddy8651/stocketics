import { call, day, isoDay } from './core';
import { openForm } from './forms';

export interface Terms { id: string; version: string; body: string; created_by: string; created_at: string }
/** A plain starting text. The company checks it and changes it on the Terms tab. */
export const BASIC_TERMS = `STOCKETICS: CLIENT TERMS

1. Our service
You will receive market research and trading ideas for the plan you paid for, from the start date to the end date on your invoice.

2. Market risk
Trading and investing carry risk. You can lose part or all of your money. Past results do not promise future results.

3. No guaranteed profit
We do not promise or guarantee any profit or return. If anyone tells you otherwise in our name, please report it to us.

4. Your decisions
You decide whether to act on our research, how much to invest and when to exit. You place every trade yourself, in your own account.

5. Your accounts and passwords
We never ask for your trading password, PIN or OTP, and we do not trade on your behalf. Do not share these with anyone.

6. Payments
Pay only to the company's official account. The fee, plan and period are shown on your invoice. Any refund follows the refund policy given to you in writing.

7. Your details
Your name, contact details, PAN and payment records are used to verify you, provide the service and meet legal requirements. We do not sell them.

8. Keep it private
Our research is for your own use. Please do not forward, publish or resell it.

9. Contact and calls
We may call or message you about your subscription. Tell us at any time if you do not want sales calls.

10. Complaints
Tell the person who handles your account about any problem. We will record it and let you know what was done.

11. Changes
If these terms change in a way that affects you, we will share the new version with you.

By replying "I agree", you confirm that you have read and understood these terms and accept them.`;

/** Publishes a new version that starts from the one in use, so only the changes need typing. */
export const writeTerms = (all: Terms[]) => { const last = all[0]; const today = day(isoDay()); const taken = all.filter(t => t.version.startsWith(today)).length;
  openForm({ title: last ? 'Update the terms' : 'Add terms', lead: last ? 'Change what you need and publish. Clients who already agreed keep the version they accepted.' : 'A basic text is filled in for you. Check it, change what you need and publish.', submit: 'Publish', done: 'New terms are in use.', wide: true,
    fields: [{ name: 'v', label: 'Version name', required: true, wide: true, value: taken ? `${today} (${taken + 1})` : today }, { name: 'b', label: 'Full terms', type: 'textarea', required: true, value: last?.body ?? BASIC_TERMS }], save: v => call('save_terms', { p_version: v.v, p_body: v.b }) }); };
