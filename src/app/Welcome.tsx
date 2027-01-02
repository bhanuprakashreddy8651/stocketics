import { useContext, useState } from 'react';
import { Moon, Pencil, Quote, Sun } from 'lucide-react';
import { isoDay, useMe } from './core';
import { ScreenContext, SCREENS } from './nav';
import { editThought, EDITS_THOUGHT, spareThought, useToday } from './thoughts';

const hourInIndia = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

/** The heading of every dashboard: the greeting, with the thought for the day filling the space on its right. The menu already shows which page this is. */
export function Welcome() {
  const id = useContext(ScreenContext) ?? 'home'; const { label } = SCREENS[id];
  const me = useMe(); const { data } = useToday(); const [hour] = useState(hourInIndia); const Icon = hour < 17 ? Sun : Moon;
  const written = data?.thought; const shown = written ?? { body: spareThought(isoDay()), author: '' }; const edit = written ? 'Change today\u2019s thought' : 'Write today\u2019s thought';
  return <header className="dash-head"><i aria-hidden="true"><Icon size={26} /></i><h1><span className="sr">{label}: </span>Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</h1>
    <section className="thought" aria-label="Thought for the day"><Quote size={26} aria-hidden="true" /><div key={shown.body}><small>Thought for the day</small><p>{shown.body}{shown.author && <cite>{shown.author}</cite>}</p></div>{EDITS_THOUGHT.includes(me.role) && data && <button className="btn sm icon" aria-label={edit} title={edit} onClick={() => editThought(isoDay(), written)}><Pencil size={14} /></button>}</section></header>;
}
