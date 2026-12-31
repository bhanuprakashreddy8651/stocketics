import { call, isoDay, personName } from '../core';
import { openForm } from '../forms';

/** Day and month only, so a list does not show anyone's age. */
export const birthdayText = (dob?: string | null) => { const m = dob?.match(/(\d{2})-(\d{2})$/); return m ? new Date(Date.UTC(2000, Number(m[1]) - 1, Number(m[2]), 12)).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''; };
export const editBirthday = (s: { id: string; name: string; dob: string | null }, own = false) => openForm({
  title: own ? 'Your birthday' : `Date of birth for ${s.name}`, lead: 'Colleagues see the wishes on the day. They do not see the year.', submit: 'Save', done: 'Date of birth saved.',
  fields: [{ name: 'd', label: 'Date of birth', type: 'date', max: isoDay(), value: /^\d{4}-/.test(s.dob ?? '') ? s.dob : '', help: 'Leave empty to remove it.' }], save: v => call('set_birthday', { p_employee: s.id, p_dob: v.d || null }),
});

/** One form for everyone whose date of birth is missing. Boxes left empty are skipped. */
export const addBirthdays = (missing: { id: string; name: string }[]) => openForm({
  title: 'Add missing birthdays', lead: 'The birthday popup opens by itself on the day, for everyone listed here with a date.', submit: 'Save birthdays', done: (n: number) => `${n} ${n === 1 ? 'birthday' : 'birthdays'} saved.`, wide: missing.length > 4,
  fields: missing.map(s => ({ name: s.id, label: personName(s.name), type: 'date' as const, max: isoDay() })),
  save: async v => {
    const filled = missing.filter(s => v[s.id]); if (!filled.length) throw new Error('Enter at least one date of birth.');
    for (const s of filled) await call('set_birthday', { p_employee: s.id, p_dob: v[s.id] }).catch(e => { throw new Error(`${personName(s.name)}: ${e.message}`); });
    return filled.length;
  },
});
