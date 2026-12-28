import React, { useEffect, useMemo, useState } from 'react';
import { Search, X, User, Users, CreditCard, ShieldCheck, PhoneCall, History } from 'lucide-react';
import { lookupClient, timeAgo, type Client360, type Client360Lead } from '../../api/leadPool';
import './leadPool.css';

const inr = (n: number | string | null | undefined) => {
  const v = Number(n);
  return Number.isFinite(v) ? `₹${v.toLocaleString('en-IN')}` : '—';
};
const initials = (name?: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0]?.toUpperCase()).join('') || '?';
const Fact: React.FC<{ label: string; value?: React.ReactNode }> = ({ label, value }) => (
  <div className="c360-fact"><span>{label}</span><strong>{value || '—'}</strong></div>
);

/** Manager / HR: everything about a client from one mobile number or name. */
export const Client360Modal: React.FC<{ initialQuery: string; onClose: () => void }> = ({ initialQuery, onClose }) => {
  const [query, setQuery] = useState(initialQuery);
  const [data, setData] = useState<Client360 | null>(null);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = async (q: string) => {
    if (!q.trim()) return;
    setLoading(true); setError('');
    try { setData(await lookupClient(q.trim())); setSelected(0); }
    catch (e) { setError(e instanceof Error ? e.message : 'Lookup failed.'); setData(null); }
    finally { setLoading(false); }
  };
  useEffect(() => { void search(initialQuery); }, [initialQuery]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const lead: Client360Lead | undefined = data?.leads[selected];
  const client = data?.clients[0];
  const paid = useMemo(() => (data?.payments ?? []).filter(p => /verif|approv|confirm|success|paid/i.test(p.status ?? ''))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0), [data]);
  const nothing = data && !data.leads.length && !data.clients.length && !data.payments.length;
  const owner = lead?.owner;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="c360-title" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="lp-modal is-wide">
        <div className="lp-modal-head">
          <div style={{ flex: 1 }}>
            <h2 id="c360-title">Client details</h2>
            <form className="c360-search" style={{ marginTop: 10 }} onSubmit={e => { e.preventDefault(); void search(query); }}>
              <input className="form-input" value={query} onChange={e => setQuery(e.target.value)} placeholder="Mobile number or client name" aria-label="Mobile number or client name" autoFocus />
              <button className="btn btn-primary" type="submit" disabled={loading}><Search size={14} /> {loading ? 'Searching…' : 'Search'}</button>
            </form>
          </div>
          <button className="lp-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="lp-modal-body">
          {error && <div className="lp-note is-error" role="alert">{error}</div>}
          {nothing && <div className="lp-empty">No lead, client or payment matches “{data.query}”.</div>}
          {data && data.leads.length > 1 && (
            <div>
              <div className="lp-muted" style={{ fontWeight: 700, marginBottom: 6 }}>{data.leads.length} matching leads</div>
              <div className="c360-tabs">
                {data.leads.map((l, i) => (
                  <button key={l.id} className={`lp-chip ${i === selected ? 'is-on' : ''}`} onClick={() => setSelected(i)}>{l.clientName} · {l.phone}</button>
                ))}
              </div>
            </div>
          )}

          {(lead || client) && (
            <section className="c360-section">
              <h3><User size={16} /> {lead?.clientName ?? client?.clientName}</h3>
              <div className="c360-facts">
                <Fact label="Mobile" value={lead?.phone ?? client?.mobile} />
                <Fact label="Email" value={lead?.email || client?.email} />
                <Fact label="City" value={lead?.city || client?.city} />
                <Fact label="Language" value={lead?.language} />
                <Fact label="Lead status" value={lead ? `${lead.status}${lead.response && lead.response !== 'Fresh' ? ` · ${lead.response}` : ''}` : undefined} />
                <Fact label="Source" value={lead?.source} />
                <Fact label="Service" value={client?.serviceName || lead?.serviceType} />
                <Fact label="Investment range" value={lead?.investmentBracket} />
                <Fact label="Lead created" value={lead ? new Date(lead.createdAt).toLocaleDateString('en-IN') : undefined} />
                <Fact label="Last activity" value={lead?.lastActivityAt ? timeAgo(lead.lastActivityAt) : lead ? 'Not called yet' : undefined} />
                {lead?.callbackDate && <Fact label="Next callback" value={`${lead.callbackDate} ${lead.callbackTime ?? ''}`} />}
                {lead?.isDND && <Fact label="DND" value="Do not disturb" />}
              </div>
            </section>
          )}

          {lead && (
            <section className="c360-section">
              <h3><Users size={16} /> Who handles this client</h3>
              <div className="c360-facts">
                <div className="c360-fact"><span>Team member (owner)</span>
                  {owner ? <div className="c360-person" style={{ marginTop: 6 }}><span className="c360-avatar">{initials(owner.name)}</span>
                    <div><strong>{owner.name}</strong><div className="lp-muted">{owner.title || owner.role}{owner.status && owner.status !== 'Active' ? ` · ${owner.status}` : ''}</div></div></div>
                    : <strong>{lead.poolStatus === 'UNASSIGNED' ? 'In the pool (unassigned)' : '—'}</strong>}
                </div>
                <Fact label="Team leader" value={lead.team?.teamHeadName} />
                <Fact label="Team" value={lead.team?.teamName} />
                <Fact label="Assigned" value={lead.assignedAt ? timeAgo(lead.assignedAt) : undefined} />
                {client && <Fact label="Client owner" value={client.ownerName || client.generatorName} />}
              </div>
            </section>
          )}

          {data && (data.payments.length > 0 || (client?.invoices?.length ?? 0) > 0) && (
            <section className="c360-section">
              <h3><CreditCard size={16} /> Payments · {inr(paid)} verified</h3>
              <div className="lp-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Date</th><th>Amount</th><th>Package</th><th>Status</th><th>UTR / bank</th><th>Verified by</th></tr></thead>
                  <tbody>
                    {data.payments.map(p => (
                      <tr key={p.id}>
                        <td>{p.date || '—'}</td><td><strong>{inr(p.amount)}</strong></td><td>{p.servicePackage || '—'}</td>
                        <td><span className={`badge ${/verif|approv|confirm|paid/i.test(p.status ?? '') ? 'badge-active' : /reject|fail/i.test(p.status ?? '') ? 'badge-danger' : 'badge-leave'}`}>{p.status || 'Pending'}</span></td>
                        <td>{p.utrNumber || '—'}<div className="lp-muted">{p.bank}</div></td>
                        <td>{p.verifiedBy || '—'}<div className="lp-muted">{p.verifiedDate}</div></td>
                      </tr>
                    ))}
                    {data.payments.length === 0 && client?.invoices?.map((inv, i) => (
                      <tr key={i}><td>{inv.date || '—'}</td><td><strong>{inr(inv.amount)}</strong></td><td>{inv.service || '—'}</td><td>{inv.status || 'Invoice'}</td><td>{inv.invoiceNo || '—'}</td><td>—</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {client && (
            <section className="c360-section">
              <h3><ShieldCheck size={16} /> Subscription & KYC</h3>
              <div className="c360-facts">
                <Fact label="Client code" value={client.clientCode} />
                <Fact label="Service" value={client.serviceName} />
                <Fact label="Start" value={client.startDate} />
                <Fact label="End" value={client.endDate} />
                <Fact label="Status" value={client.status || client.response} />
                <Fact label="KYC" value={client.kycStatus || data?.kyc[0]?.status} />
                {data?.kyc[0] && <Fact label="KRA" value={data.kyc[0].kraStatus} />}
                {data?.kyc[0]?.panMasked && <Fact label="PAN" value={data.kyc[0].panMasked} />}
              </div>
            </section>
          )}

          {data && data.calls.length > 0 && (
            <section className="c360-section">
              <h3><PhoneCall size={16} /> Recent calls</h3>
              <div className="lp-table-wrap">
                <table className="data-table">
                  <thead><tr><th>When</th><th>By</th><th>Direction</th><th>Duration</th><th>Outcome</th></tr></thead>
                  <tbody>{data.calls.map((c, i) => (
                    <tr key={i}><td>{c.timestamp}</td><td>{c.employeeName}</td><td>{c.direction}</td><td>{Math.round((c.durationSeconds || 0) / 60)} min</td><td>{c.disposition}<div className="lp-muted">{c.notes}</div></td></tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}

          {lead && (lead.history.length > 0 || lead.assignments.length > 0) && (
            <section className="c360-section">
              <h3><History size={16} /> History</h3>
              <div className="lp-grid-2">
                <div className="c360-timeline">
                  {lead.history.length === 0 && <div className="lp-muted">No call outcomes recorded.</div>}
                  {lead.history.map((h, i) => (
                    <div key={i}><strong>{h.response || h.status}</strong>{h.description ? ` — ${h.description}` : ''}
                      <small>{h.employeeName || h.byName} {h.timestamp ? `· ${new Date(h.timestamp).toLocaleString('en-IN')}` : ''}</small></div>
                  ))}
                </div>
                <div className="c360-timeline">
                  {lead.assignments.map((a, i) => (
                    <div key={i}><strong>{a.to ? `Assigned to ${a.to}` : `Returned to pool${a.from ? ` from ${a.from}` : ''}`}</strong>
                      <small>{{ auto: 'Automatic', request: 'Lead request', recycle: 'Untouched', deactivated: 'Agent deactivated' }[a.reason] ?? a.reason} · {timeAgo(a.at)}</small></div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
