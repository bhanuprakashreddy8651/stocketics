import React, { useCallback, useEffect, useState } from 'react';
import { Inbox, X } from 'lucide-react';
import { useApp } from '../../state/store';
import {
  cancelLeadRequest, listLeadRequests, loadLanguageOptions, requestLeads, requestBadge, requestStatusLabel,
  subscribeToLeadRequests, timeAgo, type LeadRequest,
} from '../../api/leadPool';
import './leadPool.css';

/** Employee / team leader: ask Manager and HR for more leads by language and count. */
export const RequestLeadsCard: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<LeadRequest[]>([]);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try { setMine(await listLeadRequests('mine', 10)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : ''); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => subscribeToLeadRequests(() => { void refresh(); }), [refresh]);

  const pending = mine.find(r => r.status === 'PENDING');
  const last = mine[0];
  return (
    <>
      <div className="lp-request-card">
        <div>
          <h3>Need more leads?</h3>
          <p>Fresh leads arrive automatically. If you run out, ask for more by language.</p>
          {pending ? (
            <div className="lp-request-status" style={{ marginTop: 8 }}>
              Your request for {pending.quantity} {pending.language ?? 'any-language'} leads is waiting for approval ({timeAgo(pending.created_at)}).
            </div>
          ) : last && (
            <div className="lp-request-status" style={{ marginTop: 8 }}>
              Last request: {requestStatusLabel(last.status)}{last.fulfilled_count ? ` — ${last.fulfilled_count} leads added` : ''}{last.decision_note ? ` · “${last.decision_note}”` : ''}
            </div>
          )}
          {error && <div className="lp-request-status" style={{ marginTop: 8 }}>{error}</div>}
        </div>
        <button className="btn" onClick={() => setOpen(true)}><Inbox size={15} /> {pending ? 'View request' : 'Request leads'}</button>
      </div>
      {open && <RequestLeadsModal mine={mine} onClose={() => setOpen(false)} onChanged={refresh} />}
    </>
  );
};

/** Full page for the team leader's "Request Leads" menu item. */
export const RequestLeadsPage: React.FC = () => (
  <div className="lp-page">
    <div className="lp-head">
      <div>
        <h1>Request leads</h1>
        <p>Leads are now assigned automatically from the pool, by language, to every employee and team leader. When you or your team need more, send a request here; the manager or HR assigns them.</p>
      </div>
    </div>
    <RequestLeadsCard />
    <div className="lp-note">To see who on your team is short of fresh leads, open <strong>Leads → New Leads</strong>. Manual allotment between team members has been switched off.</div>
  </div>
);

export const RequestLeadsModal: React.FC<{ mine: LeadRequest[]; onClose: () => void; onChanged: () => void }> = ({ mine, onClose, onChanged }) => {
  const { showToast } = useApp();
  const [options, setOptions] = useState<{ language: string; available: number }[]>([]);
  const [language, setLanguage] = useState('');
  const [quantity, setQuantity] = useState(25);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = mine.find(r => r.status === 'PENDING');

  useEffect(() => {
    loadLanguageOptions().then(setOptions).catch(e => setError(e instanceof Error ? e.message : 'Could not load languages.'));
  }, []);
  const available = language ? options.find(o => o.language === language)?.available ?? 0 : options.reduce((s, o) => s + o.available, 0);

  const submit = async () => {
    setBusy(true); setError('');
    try {
      await requestLeads(quantity, language || null, note.trim());
      showToast('Request sent. Your manager and HR have been notified.', 'success');
      onChanged(); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send the request.'); }
    finally { setBusy(false); }
  };
  const cancel = async (id: string) => {
    setBusy(true);
    try { await cancelLeadRequest(id); showToast('Request cancelled.', 'info'); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not cancel.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="lp-req-title" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="lp-modal">
        <div className="lp-modal-head">
          <div><h2 id="lp-req-title">Request leads</h2><p>Your manager or HR checks the pool and assigns them to you.</p></div>
          <button className="lp-icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="lp-modal-body">
          {pending ? (
            <div className="lp-note">
              You asked for <strong>{pending.quantity} {pending.language ?? 'any-language'}</strong> leads {timeAgo(pending.created_at)}. It is waiting for approval.
              <div style={{ marginTop: 8 }}><button className="btn btn-secondary btn-sm" onClick={() => cancel(pending.id)} disabled={busy}>Cancel this request</button></div>
            </div>
          ) : (
            <div className="lp-form">
              <div className="lp-form-row">
                <label>Language
                  <select className="form-select" value={language} onChange={e => setLanguage(e.target.value)}>
                    <option value="">Any language</option>
                    {options.map(o => <option key={o.language} value={o.language}>{o.language} ({o.available.toLocaleString('en-IN')} available)</option>)}
                  </select>
                </label>
                <label>How many leads
                  <input className="form-input" type="number" min={1} max={500} value={quantity}
                    onChange={e => setQuantity(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
                </label>
              </div>
              <div className="lp-chips">{[10, 25, 50, 100].map(n => (
                <button key={n} type="button" className={`lp-chip ${quantity === n ? 'is-on' : ''}`} onClick={() => setQuantity(n)}>{n}</button>
              ))}</div>
              <label>Note for your manager (optional)
                <input className="form-input" value={note} onChange={e => setNote(e.target.value)} maxLength={200} placeholder="e.g. Finished today’s Telugu leads" />
              </label>
              <div className={`lp-note ${available < quantity ? 'is-warn' : ''}`}>
                {available.toLocaleString('en-IN')} {language || ''} leads are in the pool right now.
                {available < quantity && ' You may get fewer than you ask for.'}
              </div>
            </div>
          )}
          {mine.length > 0 && (
            <div>
              <div className="lp-muted" style={{ fontWeight: 700, marginBottom: 6 }}>Your recent requests</div>
              {mine.slice(0, 5).map(r => (
                <div key={r.id} className="lp-req" style={{ padding: '8px 12px' }}>
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{r.quantity} {r.language ?? 'any-language'} leads · {timeAgo(r.created_at)}</div>
                    {(r.decision_note || r.decided_by_name) && <div className="lp-req-meta">{r.decided_by_name}{r.decision_note ? `: “${r.decision_note}”` : ''}</div>}
                  </div>
                  <span className={`badge ${requestBadge(r.status)}`}>{requestStatusLabel(r.status)}{r.fulfilled_count ? ` (${r.fulfilled_count})` : ''}</span>
                </div>
              ))}
            </div>
          )}
          {error && <div className="lp-note is-error" role="alert">{error}</div>}
        </div>
        <div className="lp-modal-foot">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
          {!pending && <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'Sending…' : `Request ${quantity} leads`}</button>}
        </div>
      </div>
    </div>
  );
};
