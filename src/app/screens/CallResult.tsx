import { addDays, day, isoDay, when } from '../core';
import { localTime as local } from '../followUps';
import { asksReason, OUTCOMES, RESULTS, type Answer, type Plan } from './callAnswers';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** What happens next, in one line, before anything is saved. */
function next(a: Answer, p?: Plan | null): { text: string; tone: string } | null {
  switch (a.outcome) {
    case 'Not reachable': return a.at ? { text: `You will call again on ${when(new Date(a.at).toISOString())}.`, tone: '' } : !p ? null : p.rests ? { text: `${p.missed} calls without an answer. This lead now rests for ${days(p.miss_days)}${p.auto ? ', then goes to another caller' : ''}.`, tone: 'warn' } : { text: `Try ${p.missed} of ${p.tries}. The CRM brings this lead back on ${when(p.next)}, so the client is not called every day.`, tone: '' };
    case 'Not interested': return !p ? null : p.last ? { text: 'They have said no three times. This lead is closed and will not be called again.', tone: 'warn' } : { text: `This lead rests for ${days(p.refuse_days)}${p.auto ? ', then another caller tries once more' : ', then it can be given out again'}.`, tone: '' };
    case 'Invalid': return { text: 'This lead is closed. It is never given out again.', tone: 'warn' };
    case 'Do not call': return { text: 'This lead is removed from every list and pool for good. The same number cannot be uploaded or given to anyone again.', tone: 'bad' };
    case 'Closed won': return { text: 'The client agreed to pay. Saving starts the order and asks for the payment details. They join Closed won when Finance verifies the first payment.', tone: 'ok' };
    default: return a.at ? { text: `A popup reminds you on ${when(new Date(a.at).toISOString())}. Nobody else calls this client before then.`, tone: '' } : null;
  }
}
/** The response buttons, and under them only the questions the chosen response needs. */
export function CallResult({ value: a, onChange, plan }: { value: Answer; onChange: (a: Answer) => void; plan?: Plan | null }) {
  const r = RESULTS[a.outcome]; const said = next(a, plan); const today = isoDay();
  return <><fieldset className="field"><span>What happened?</span><div className="outcomes">{OUTCOMES.map(o => { const Icon = RESULTS[o].icon; return <button type="button" key={o} className="chip" aria-pressed={a.outcome === o} onClick={() => a.outcome !== o && onChange({ outcome: o, at: '', picked: '', reason: '' })}><Icon size={15} aria-hidden="true" />{o}</button>; })}</div></fieldset>
    {r && <div className="result" key={a.outcome}>
      {r.reasons && <fieldset className="field"><span>{asksReason(a.outcome) ? r.asks : 'What do they want?'}{asksReason(a.outcome) && <em> *</em>}</span><div className="row">{r.reasons.map(x => <button type="button" key={x} className="chip" aria-pressed={a.reason === x} onClick={() => onChange({ ...a, reason: a.reason === x ? '' : x })}>{x}</button>)}</div></fieldset>}
      {r.times && <div className="field"><span>{r.asks}{r.date && <em> *</em>}</span><div className="row">{!r.date && <button type="button" className="chip" aria-pressed={!a.at} onClick={() => onChange({ ...a, at: '', picked: '' })}>{plan?.rests ? `Rest until ${day(addDays(today, plan.miss_days))}` : 'Let the CRM choose'}</button>}{r.times.map(([l, v]) => <button type="button" key={l} className="chip" aria-pressed={a.picked === l} onClick={() => onChange({ ...a, at: v(), picked: l })}>{l}</button>)}<input className="input" style={{ width: 'auto' }} type="datetime-local" aria-label={r.asks} min={local(new Date())} max={`${addDays(today, 365)}T23:59`} value={a.at} onChange={e => onChange({ ...a, at: e.target.value, picked: '' })} /></div></div>}
      {said && <p className={`goes ${said.tone}`} role="status">{said.text}</p>}</div>}</>;
}
