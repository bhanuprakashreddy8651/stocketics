import { call, isoDay } from '../core';
import { openForm } from '../forms';

/** Day and month only, so a list does not show anyone's age. */
export const birthdayText = (dob?: string | null) => { const m = dob?.match(/(\d{2})-(\d{2})$/); return m ? new Date(Date.UTC(2000, Number(m[1]) - 1, Number(m[2]), 12)).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''; };
export const editBirthday = (s: { id: string; name: string; dob: string | null }, own = false) => openForm({
  title: own ? 'Your birthday' : `Date of birth for ${s.name}`, lead: 'Colleagues see the wishes on the day. They do not see the year.', submit: 'Save', done: 'Date of birth saved.',
  fields: [{ name: 'd', label: 'Date of birth', type: 'date', max: isoDay(), value: /^\d{4}-/.test(s.dob ?? '') ? s.dob : '', help: 'Leave empty to remove it.' }], save: v => call('set_birthday', { p_employee: s.id, p_dob: v.d || null }),
});
