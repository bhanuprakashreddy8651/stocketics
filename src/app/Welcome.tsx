import { useState } from 'react';
import { Cake, Moon, Pencil, Shuffle, Sun } from 'lucide-react';
import { isoDay, useMe } from './core';
import { editThought, EDITS_THOUGHT, otherThought, spareThought, useToday } from './thoughts';

const hourInIndia = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

/** On everyone's first screen: one line with a greeting, the thought for the day and today's birthdays. The person's name is already in the sidebar. */
export function Welcome() {
  const me = useMe(); const { data, wish } = useToday(); const [step, setStep] = useState(0); const [hour] = useState(hourInIndia); const Icon = hour < 17 ? Sun : Moon;
  const written = data?.thought; const shown = step ? { body: otherThought(isoDay(), step), author: '' } : written ?? { body: spareThought(isoDay()), author: '' }; const born = data?.birthdays ?? []; const edit = written ? 'Change today\u2019s thought' : 'Write today\u2019s thought';
  return <section className="hello" aria-label="Thought for the day"><Icon size={20} aria-hidden="true" />
    <p className="hello-text"><strong>Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</strong><span key={shown.body} aria-live="polite">{shown.body}{shown.author && <cite>{shown.author}</cite>}</span></p>
    <div className="hello-do">{born.length > 0 && wish && <button className="is-cake" onClick={wish}><Cake size={15} />{born.some(b => b.mine) ? 'It is your birthday' : born.length > 1 ? `${born.length} birthdays today` : `${born[0].name}\u2019s birthday`}</button>}
      <button aria-label="Next thought" title="Next thought" onClick={() => setStep(step + 1)}><Shuffle size={15} /></button>{EDITS_THOUGHT.includes(me.role) && data && <button aria-label={edit} title={edit} onClick={() => editThought(isoDay(), written)}><Pencil size={14} /></button>}</div></section>;
}
