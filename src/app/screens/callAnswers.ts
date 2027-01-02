import { Ban, CalendarClock, CircleSlash, Moon, PhoneMissed, Repeat2, ThumbsUp, Trophy, type LucideIcon } from 'lucide-react';
import { localTime as local } from '../followUps';

/** What saving a response will do to this lead, worked out by the database. */
export interface Plan { missed: number; tries: number; rests: boolean; next: string; miss_days: number; refused: number; last: boolean; refuse_days: number; auto: boolean }
export interface Answer { outcome: string; at: string; picked: string; reason: string }
interface Result { icon: LucideIcon; asks: string; /** The caller must give a date. */ date?: boolean; reasons?: string[]; times?: [string, () => string][]; note: string }

const at = (days: number, hour: number) => () => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return local(d); };
const soon = (hours: number) => () => local(new Date(Date.now() + hours * 3600000));
/** Each response opens only what it needs. */
export const RESULTS: Record<string, Result> = {
  'Not reachable': { icon: PhoneMissed, asks: 'Next try', times: [['In 3 hours', soon(3)], ['Tomorrow 10 am', at(1, 10)], ['Tomorrow 4 pm', at(1, 16)]], note: 'Rang out, switched off, busy' },
  'Call back': { icon: CalendarClock, asks: 'When did they ask you to call?', date: true, times: [['In 1 hour', soon(1)], ['In 3 hours', soon(3)], ['Tomorrow 10 am', at(1, 10)], ['Tomorrow 4 pm', at(1, 16)]], note: 'What they said' },
  Interested: { icon: ThumbsUp, asks: 'When will you call to close it?', date: true, reasons: ['Wants plan details', 'Wants to discuss the price', 'Ready to pay soon'], times: [['Tomorrow 10 am', at(1, 10)], ['Tomorrow 4 pm', at(1, 16)], ['In 3 days', at(3, 11)]], note: 'Plan they like, budget, questions' },
  'Follow-up': { icon: Repeat2, asks: 'When should you follow up?', date: true, times: [['In 3 days', at(3, 11)], ['Next week', at(7, 11)], ['In 2 weeks', at(14, 11)], ['Next month', at(30, 11)]], note: 'What to talk about next time' },
  'Not interested': { icon: CircleSlash, asks: 'Why not?', reasons: ['No money now', 'Does not trade', 'Uses another company', 'Had a loss before', 'No reason given'], note: 'Anything that helps the next caller' },
  Invalid: { icon: Moon, asks: 'What is wrong with the number?', reasons: ['Wrong person', 'Number does not exist', 'Not in use'], note: 'Optional' },
  'Do not call': { icon: Ban, asks: '', note: 'What they said' },
  'Closed won': { icon: Trophy, asks: '', note: 'Plan, amount and how they will pay' },
};
export const OUTCOMES = Object.keys(RESULTS);
export const asksReason = (o: string) => ['Not interested', 'Invalid'].includes(o);
export const complete = (a: Answer) => !!a.outcome && (!RESULTS[a.outcome].date || !!a.at) && (!asksReason(a.outcome) || !!a.reason);
export const sends = (a: Answer) => RESULTS[a.outcome]?.times && a.at ? new Date(a.at).toISOString() : null;
