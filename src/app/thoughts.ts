import { createContext, useContext } from 'react';
import { call, isoDay, type Role } from './core';
import { openForm } from './forms';

export interface TeamToday { day: string; thought: { body: string; author: string } | null; birthdays: { name: string; department: string; mine: boolean }[] }
export const TodayContext = createContext<{ data?: TeamToday; wish?: () => void }>({});
export const useToday = () => useContext(TodayContext);
/** Admin, HR and managers choose the thought for the day. */
export const EDITS_THOUGHT: Role[] = ['super_admin', 'admin', 'hr', 'manager'];
/** The birthday popup is for staff, not for the two administrator roles. */
export const NO_WISHES: Role[] = ['super_admin', 'admin'];

/** Shown on days when nobody has written one. A different one each day. */
const SPARE = [
  'Every follow-up you make today is a door you left open yesterday.', 'Listen first. The right words come easier when the client has finished theirs.', 'Small steps, taken daily, reach places big plans only talk about.',
  'A clear promise kept is worth more than a big promise made.', 'The next call does not know how the last one went. Start fresh.', 'Good teams share the load. Great teams share the credit.',
  'Be patient with results and strict with effort.', 'Trust is built in minutes and remembered for years.', 'Do the hard thing first and the rest of the day gets lighter.',
  'Curiosity turns a routine call into a real conversation.', 'You do not need a perfect day. You need one good hour, then another.', 'Accuracy is a form of respect. Check it once more.',
  'Progress is quiet. Keep going even when nobody claps.', 'Help someone today without being asked. It comes back.', 'A calm voice solves more than a loud one.',
  'Today\u2019s habits are next year\u2019s results.', 'Ask one better question than you did yesterday.', 'If it matters to the client, it matters.',
  'Rest is part of the work. Come back sharper.', 'Confidence grows from preparation, not from luck.', 'Finish what you start, even if you finish it slowly.',
  'Mistakes are useful when you write down what they taught you.', 'Speak about the plan as if you had to live with it.', 'Energy is contagious. Bring the kind you want to catch.',
  'One honest no saves ten awkward maybes.', 'The best time to update your notes is right now.', 'Aim to be reliable before you aim to be remarkable.',
  'Your work has a person at the other end of it. Do it for them.', 'Every expert once asked the question you are afraid to ask.', 'Win the morning and the day will follow.', 'Leave today a little better organised than you found it.',
];
const place = (day: string) => Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000);
export const spareThought = (day: string) => SPARE[place(day) % SPARE.length];
/** The next ready-made ones, for someone who wants to read more. */
export const otherThought = (day: string, step: number) => SPARE[(place(day) + step) % SPARE.length];

export const editThought = (day = isoDay(), now?: { body: string; author: string } | null) => openForm({
  title: now ? 'Change the thought' : 'Add a thought for the day', lead: 'Everyone sees it on their first screen that day.', submit: 'Save thought', done: 'Thought saved.',
  fields: [{ name: 'd', label: 'Day', type: 'date', required: true, min: isoDay(), value: day }, { name: 'a', label: 'Who said it', value: now?.author, help: 'Optional' }, { name: 'b', label: 'Thought or quote', type: 'textarea', required: true, value: now?.body, help: 'Up to 280 characters' }],
  save: v => call('save_thought', { p_day: v.d, p_body: v.b, p_author: v.a }),
});
