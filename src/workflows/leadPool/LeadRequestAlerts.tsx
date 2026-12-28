import React, { useEffect, useRef, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { subscribeToLeadRequests, requestStatusLabel, type LeadRequest } from '../../api/leadPool';
import './leadPool.css';

/**
 * Realtime popups for lead requests, mounted once in the app shell.
 * Manager / HR: a popup for each new request, with a shortcut to the queue.
 * Employee / team leader: a toast when their own request is decided.
 * The database only sends rows each user may read (lead_requests RLS).
 */
export const LeadRequestAlerts: React.FC = () => {
  const { role, currentUser, setActiveTab, showToast } = useApp();
  const [popups, setPopups] = useState<LeadRequest[]>([]);
  const me = useRef({ role, id: currentUser.id });
  useEffect(() => { me.current = { role, id: currentUser.id }; }, [role, currentUser.id]);

  useEffect(() => subscribeToLeadRequests((event, row) => {
    const { role: r, id } = me.current;
    if ((r === 'manager' || r === 'hr') && event === 'INSERT' && row.status === 'PENDING') {
      setPopups(p => [row, ...p.filter(x => x.id !== row.id)].slice(0, 3));
    }
    if ((r === 'manager' || r === 'hr') && event === 'UPDATE' && row.status !== 'PENDING') {
      setPopups(p => p.filter(x => x.id !== row.id));
    }
    if ((r === 'employee' || r === 'team_leader') && event === 'UPDATE' && row.requester_employee === id
      && row.status !== 'PENDING' && row.status !== 'CANCELLED') {
      showToast(row.status === 'REJECTED'
        ? `Your lead request was rejected${row.decision_note ? `: ${row.decision_note}` : '.'}`
        : `${row.fulfilled_count} new ${row.language ?? ''} leads were added to your list (${requestStatusLabel(row.status).toLowerCase()}).`,
        row.status === 'REJECTED' ? 'warning' : 'success');
    }
  }), [showToast]);

  if (popups.length === 0) return null;
  return (
    <div className="lp-popup-stack" aria-live="polite">
      {popups.map(p => (
        <div key={p.id} className="lp-popup" role="alertdialog" aria-labelledby={`lp-pop-${p.id}`}>
          <h3 id={`lp-pop-${p.id}`}><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><BellRing size={15} color="var(--stocketics-blue-600)" /> New lead request</span>
            <button className="lp-icon-btn" style={{ width: 26, height: 26 }} onClick={() => setPopups(x => x.filter(y => y.id !== p.id))} aria-label="Dismiss"><X size={13} /></button>
          </h3>
          <p><strong>{p.requester_name}</strong> ({p.requester_role === 'team_lead' ? 'team leader' : 'employee'}) wants <strong>{p.quantity} {p.language ?? 'any-language'}</strong> leads.{p.note ? ` “${p.note}”` : ''}</p>
          <div className="lp-popup-actions">
            <button className="btn btn-primary btn-sm" onClick={() => { setActiveTab('lead-requests'); setPopups(x => x.filter(y => y.id !== p.id)); }}>Review now</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setPopups(x => x.filter(y => y.id !== p.id))}>Later</button>
          </div>
        </div>
      ))}
    </div>
  );
};
