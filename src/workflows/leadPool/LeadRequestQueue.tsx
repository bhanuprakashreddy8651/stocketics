import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { decideLeadRequest, requestBadge, requestStatusLabel, timeAgo, type LeadRequest, type PoolLanguageRow } from '../../api/leadPool';

interface Props {
  requests: LeadRequest[];
  languages: PoolLanguageRow[];
  totalUnassigned: number;
  onDecided: () => void;
  compact?: boolean;
}

/** Pending requests with stock check; Manager/HR assign or reject in place. */
export const LeadRequestQueue: React.FC<Props> = ({ requests, languages, totalUnassigned, onDecided, compact }) => {
  const { showToast } = useApp();
  const [open, setOpen] = useState<{ id: string; mode: 'fulfill' | 'reject' } | null>(null);
  const [qty, setQty] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const stockFor = (r: LeadRequest) => r.language
    ? languages.find(l => l.language === r.language)?.unassigned ?? 0
    : totalUnassigned;

  const start = (r: LeadRequest, mode: 'fulfill' | 'reject') => {
    setOpen({ id: r.id, mode });
    setQty(Math.min(r.quantity, stockFor(r)) || r.quantity);
    setNote('');
  };

  const submit = async (r: LeadRequest) => {
    if (!open) return;
    setBusy(true);
    try {
      const res = await decideLeadRequest(r.id, open.mode, open.mode === 'fulfill' ? qty : null, note);
      showToast(open.mode === 'fulfill'
        ? `${res.assigned} ${r.language ?? ''} leads assigned to ${r.requester_name}.`
        : `Request from ${r.requester_name} rejected.`, open.mode === 'fulfill' ? 'success' : 'info');
      setOpen(null);
      onDecided();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Could not save the decision.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (requests.length === 0) {
    return <div className="lp-empty">No requests waiting. New requests from employees and team leaders appear here and as a popup.</div>;
  }

  return (
    <div>
      {requests.map(r => {
        const stock = stockFor(r);
        const short = r.status === 'PENDING' && stock < r.quantity;
        const editing = open?.id === r.id;
        return (
          <div key={r.id} className="lp-req">
            <div>
              <div className="lp-req-title">
                {r.requester_name} wants {r.quantity} {r.language ?? 'any-language'} lead{r.quantity === 1 ? '' : 's'}
              </div>
              <div className="lp-req-meta">
                {r.requester_role === 'team_lead' ? 'Team leader' : 'Employee'} · {timeAgo(r.created_at)}
                {r.note && <> · “{r.note}”</>}
              </div>
              {r.status === 'PENDING' ? (
                <div className={`lp-req-stock ${short ? 'is-short' : ''}`}>
                  {stock.toLocaleString('en-IN')} {r.language ?? ''} lead{stock === 1 ? '' : 's'} in the pool
                  {short && (stock === 0 ? ' — none to give; upload more or reject' : ' — not enough for the full request')}
                </div>
              ) : (
                <div className="lp-req-stock">
                  <span className={`badge ${requestBadge(r.status)}`}>{requestStatusLabel(r.status)}</span>{' '}
                  {r.fulfilled_count > 0 && `${r.fulfilled_count} assigned `}
                  {r.decided_by_name && `by ${r.decided_by_name} `}{timeAgo(r.decided_at)}
                  {r.decision_note && ` · “${r.decision_note}”`}
                </div>
              )}
              {editing && (
                <div className="lp-form" style={{ marginTop: 10 }}>
                  {open.mode === 'fulfill' ? (
                    <div className="lp-form-row">
                      <label>Leads to assign
                        <input className="form-input" type="number" min={1} max={Math.min(500, Math.max(stock, 1))} value={qty}
                          onChange={e => setQty(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
                      </label>
                      <label>Note (optional)
                        <input className="form-input" value={note} onChange={e => setNote(e.target.value)} maxLength={200} />
                      </label>
                    </div>
                  ) : (
                    <label>Reason for rejecting (the requester sees this)
                      <input className="form-input" value={note} onChange={e => setNote(e.target.value)} maxLength={200} autoFocus
                        placeholder="e.g. Finish your current fresh leads first" />
                    </label>
                  )}
                  <div className="lp-req-actions" style={{ justifyContent: 'flex-start' }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => setOpen(null)} disabled={busy}>Back</button>
                    <button className={`btn btn-sm ${open.mode === 'fulfill' ? 'btn-primary' : 'btn-danger'}`} disabled={busy || (open.mode === 'reject' && !note.trim())}
                      onClick={() => submit(r)}>
                      {busy ? 'Saving…' : open.mode === 'fulfill' ? `Assign ${qty} leads` : 'Reject request'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            {r.status === 'PENDING' && !editing && (
              <div className="lp-req-actions">
                <button className="btn btn-secondary btn-sm" onClick={() => start(r, 'reject')}><X size={14} /> Reject</button>
                <button className="btn btn-primary btn-sm" onClick={() => start(r, 'fulfill')} disabled={stock === 0}>
                  <Check size={14} /> {compact ? 'Assign' : stock >= r.quantity ? `Assign ${r.quantity}` : `Assign ${stock}`}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
