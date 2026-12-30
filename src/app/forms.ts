import type { ReactNode } from 'react';
import { isoDay } from './core';

/* Forms and files any screen can open. The dialog itself is drawn by Host in ui.tsx. */
export interface FieldSpec {
  name: string; label: string; type?: 'text' | 'number' | 'date' | 'datetime-local' | 'month' | 'email' | 'tel' | 'select' | 'textarea' | 'checkbox' | 'languages';
  options?: (string | { value: string; label: string })[]; value?: any; required?: boolean; help?: string; wide?: boolean; min?: string | number; max?: string | number; step?: string; placeholder?: string; show?: (v: Values) => boolean;
}
export type Values = Record<string, any>;
export interface FormSpec { title: string; subtitle?: string; lead?: ReactNode; fields: FieldSpec[]; submit: string; cancel?: string; icon?: ReactNode; danger?: boolean; wide?: boolean; done?: string | ((r: any) => string); save: (v: Values) => Promise<unknown>; after?: (r: any) => void }
let formSink: (f: FormSpec) => void = () => {};
/** Opens a form or confirmation. Errors stay in the dialog, so nothing typed is lost. */
export const openForm = (spec: FormSpec) => formSink(spec);
/** Every rejection asks for a reason. */
export const askReason = (title: string, submit: string, save: (reason: string) => Promise<unknown>, done: string, lead?: string) =>
  openForm({ title, lead, submit, danger: true, done, fields: [{ name: 'reason', label: 'Reason', type: 'textarea', required: true }], save: v => save(v.reason) });
export const onForm = (sink: typeof formSink) => { formSink = sink; };

export const plain = (v: unknown) => v == null ? '' : v;
export async function exportExcel(name: string, head: string[], rows: unknown[][]) {
  const XLSX = await import('xlsx'); const sheet = XLSX.utils.aoa_to_sheet([head, ...rows]); sheet['!cols'] = head.map(h => ({ wch: Math.max(14, h.length + 2) }));
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31)); XLSX.writeFile(book, `${name} ${isoDay()}.xlsx`);
}
