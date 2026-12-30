import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, Phone, ShieldAlert, X } from 'lucide-react';
import { call, db, initials, ROLE_NAMES, toast, when, type Me, type Role } from './core';
import { Dialog } from './ui';

interface Alert { id: string; searcher_name: string; searcher_role: Role; client_ref: string; client_name: string; client_phone: string; created_at: string }

/** The original CRM's two-note chime. Browsers may keep it silent until the page has been clicked. */
function chime() {
  try {
    const ctx = new AudioContext(), osc = ctx.createOscillator(), gain = ctx.createGain(); osc.type = 'sine'; osc.frequency.setValueAtTime(523.25, ctx.currentTime); osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.15);
    gain.gain.setValueAtTime(0.15, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35); osc.connect(gain); gain.connect(ctx.destination); osc.onended = () => void ctx.close(); osc.start(); osc.stop(ctx.currentTime + 0.35);
  } catch { /* sound is optional */ }
}
/** Tells someone, straight away, that a colleague opened one of their clients. Stays until they close it. */
export function ClientAlerts({ me, hold, onView }: { me: Me; hold: boolean; onView: (ref: string) => void }) {
  const [alerts, setAlerts] = useState<Alert[]>([]); const [at, setAt] = useState(0); const known = useRef(new Set<string>()); const mine = me.employeeId;
  const load = useCallback(() => { if (!mine) return; void db().from('client_alerts').select('id,searcher_name,searcher_role,client_ref,client_name,client_phone,created_at').is('seen_at', null).order('created_at', { ascending: false }).limit(50).then(({ data }) => {
    if (!data) return; const rows = data as Alert[]; if (rows.some(a => !known.current.has(a.id))) chime(); rows.forEach(a => known.current.add(a.id)); setAlerts(rows); }); }, [mine]);
  useEffect(() => {
    if (!mine) return; load(); const t = setInterval(load, 30000); window.addEventListener('focus', load);
    const live = db().channel(`client-alerts-${mine}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'client_alerts', filter: `owner_id=eq.${mine}` }, load).subscribe();
    return () => { clearInterval(t); window.removeEventListener('focus', load); void db().removeChannel(live); };
  }, [mine, load]);
  const a = alerts[Math.min(at, alerts.length - 1)]; if (!a || hold) return null;
  const done = (ids: string[]) => { setAlerts(alerts.filter(x => !ids.includes(x.id))); setAt(0); call('seen_client_alerts', { p_ids: ids }).catch(e => { toast(e.message); load(); }); };
  return <Dialog kind="notice" title="Your client was searched" onClose={() => done([a.id])}><div className="spotted">
    <header><span className="spotted-icon"><ShieldAlert size={22} /></span><div className="grow"><h2>Your client was searched</h2><p>A colleague opened one of your clients</p></div><button aria-label="Close" onClick={() => done([a.id])}><X size={16} /></button></header>
    <div className="spotted-body">
      {alerts.length > 1 && <div className="spotted-pager"><span className="grow">{Math.min(at, alerts.length - 1) + 1} of {alerts.length}</span><button aria-label="Newer" disabled={at === 0} onClick={() => setAt(at - 1)}><ChevronLeft size={16} /></button><button aria-label="Older" disabled={at >= alerts.length - 1} onClick={() => setAt(at + 1)}><ChevronRight size={16} /></button></div>}
      <div className="spotted-who"><span className="avatar">{initials(a.searcher_name)}</span><div className="grow"><small>Searched by</small><strong>{a.searcher_name}</strong><span>{ROLE_NAMES[a.searcher_role] ?? ''}</span></div><time><Clock size={12} /> {when(a.created_at)}</time></div>
      <div className="spotted-client"><small>Your client</small><strong>{a.client_name}</strong><span className="num"><Phone size={13} /> {a.client_phone}</span></div>
      <div className="spotted-foot">{alerts.length > 1 && <button className="btn ghost" onClick={() => done(alerts.map(x => x.id))}>Close all</button>}<button className="btn" onClick={() => done([a.id])}>Got it</button><button className="btn primary" onClick={() => { done([a.id]); onView(a.client_ref); }}>View client</button></div></div></div></Dialog>;
}
