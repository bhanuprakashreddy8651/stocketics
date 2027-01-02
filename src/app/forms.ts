import type { ReactNode } from 'react';

/* Forms any screen can open. The dialog itself is drawn by Host in ui.tsx. */
export interface FieldSpec {
  name: string; label: string; type?: 'text' | 'number' | 'date' | 'datetime-local' | 'month' | 'email' | 'tel' | 'select' | 'textarea' | 'checkbox' | 'languages' | 'amounts';
  options?: (string | { value: string; label: string })[]; value?: any; required?: boolean; help?: string; wide?: boolean; min?: string | number; max?: string | number; step?: string; placeholder?: string; show?: (v: Values) => boolean;
  /** For 'amounts': what to say under each chosen language's number. */
  hint?: (choice: string) => string;
  /** Choices and help that follow another answer. `clears` empties the answer that depends on this one. */
  optionsFor?: (v: Values) => { value: string; label: string }[]; helpFor?: (v: Values) => string; clears?: string;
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
