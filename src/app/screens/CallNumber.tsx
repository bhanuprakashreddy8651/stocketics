import { useEffect, useRef, useState } from 'react';
import { Loader2, LockKeyhole, Phone } from 'lucide-react';
import { call, errorText, go, OPEN_LEAD, openLead, when } from '../core';

interface Opened { phone: string; others: string[]; by: string; at: string }
export interface Owed { lead_id: string | null; case_id: string | null; name: string }

const spaced = (n: string) => `${n.slice(0, 5)} ${n.slice(5)}`;
/** The number of the one client on screen. It is asked for when the client opens, each opening is recorded, and it is gone once the next client is on screen. */
export function CallNumber({ lead, order, masked, onCall, onAsked }: { lead?: string; order?: string; masked: string; /** The caller starts the call. */ onCall: () => void; /** The list of calls without a result has changed. */ onAsked: () => void }) {
  const [open, setOpen] = useState<Opened>(); const [problem, setProblem] = useState(''); const [called, setCalled] = useState(false); const [tries, setTries] = useState(0); const asked = useRef(onAsked); useEffect(() => { asked.current = onAsked; });
  // Not a live list: saving the call must not ask for the number again.
  useEffect(() => {
    let here = true;
    call<Opened>('call_number', { p_lead: lead ?? null, p_case: order ?? null }).then(r => { if (here) { setOpen(r); setProblem(''); } }, reason => { if (here) setProblem(errorText(reason)); }).finally(() => { if (here) asked.current(); });
    return () => { here = false; };
  }, [lead, order, tries]);
  if (!open) return <div className={`num-box ${problem ? 'is-locked' : ''}`}>{problem ? <LockKeyhole size={20} aria-hidden="true" /> : <Loader2 size={20} className="spin" aria-hidden="true" />}<div className="grow"><strong className="num">{masked}</strong><small role="status">{problem || 'Getting the number\u2026'}</small></div>{problem && <button className="btn" onClick={() => { setProblem(''); setTries(n => n + 1); }}>Try again</button>}</div>;
  const dial = () => { setCalled(true); onCall(); if (window.matchMedia('(pointer: coarse)').matches) window.location.href = `tel:${open.phone}`; };
  return <div className="num-box is-open"><Phone size={20} aria-hidden="true" /><div className="grow"><strong className="num">{spaced(open.phone)}</strong>{open.others.length > 0 && <span className="num">Other number: {open.others.map(spaced).join(', ')}</span>}<small>Shown to {open.by}, {when(open.at)}. Save a result after the call.</small></div>{called ? <a className="btn" href={`tel:${open.phone}`}><Phone size={16} />Dial again</a> : <button className="btn primary" onClick={dial}><Phone size={16} />Call client</button>}</div>;
}
/** Calls that still need a result. The database stops a sixth number until one of them is saved. */
export function OwedCalls({ owed }: { owed: Owed[] }) {
  if (!owed.length) return null;
  return <div className="note warn"><div className="row"><span className="grow" style={{ flexBasis: 220 }}>{owed.length === 1 ? 'One earlier call has' : `${owed.length} earlier calls have`} no result yet.{owed.length >= 5 && ' Save one to see another number.'}</span>{owed.slice(0, 5).map(o => <button key={o.lead_id ?? o.case_id} className="btn sm" onClick={() => { if (o.lead_id) openLead(o.lead_id); else { go(`calling/payments/${o.case_id}`); window.dispatchEvent(new Event(OPEN_LEAD)); } }}>{o.name}</button>)}</div></div>;
}
