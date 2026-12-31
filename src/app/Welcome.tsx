import { useContext, useState } from 'react';
import { Moon, Pencil, Quote, Sun } from 'lucide-react';
import { isoDay, useMe } from './core';
import { ScreenContext, SCREENS } from './nav';
import { editThought, EDITS_THOUGHT, spareThought, useToday } from './thoughts';

const hourInIndia = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

/** The heading of every dashboard, in the same style as every other page. The greeting and the thought for the day come above it. */
export function Welcome({ lead }: { lead: string }) {
  const id = useContext(ScreenContext) ?? 'home'; const { label, icon: Sign } = SCREENS[id];
  const me = useMe(); const { data } = useToday(); const [hour] = useState(hourInIndia); const Icon = hour < 17 ? Sun : Moon;
  const written = data?.thought; const shown = written ?? { body: spareThought(isoDay()), author: '' }; const edit = written ? 'Change today\u2019s thought' : 'Write today\u2019s thought';
  return <><div className="greet"><p className="hello"><i aria-hidden="true"><Icon size={22} /></i><strong>Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</strong></p>
    <section className="say" aria-label="Thought for the day"><Quote size={18} aria-hidden="true" /><p><small>Thought for the day</small><span key={shown.body}>{shown.body}{shown.author && <cite>{shown.author}</cite>}</span></p>{EDITS_THOUGHT.includes(me.role) && data && <button className="btn sm icon" aria-label={edit} title={edit} onClick={() => editThought(isoDay(), written)}><Pencil size={14} /></button>}</section></div>
    <header className="page-head dash-head"><i aria-hidden="true"><Sign size={22} /></i><div className="page-name"><h1>{label}</h1><p>{lead}</p></div></header></>;
}
