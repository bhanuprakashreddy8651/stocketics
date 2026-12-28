import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Upload, Zap, RotateCcw, Pause, Play, Pencil } from 'lucide-react';
import { useApp } from '../../state/store';
import {
  loadPoolSummary, listLeadRequests, runAssignment, recycleLeads, saveAssignmentSettings, setAgentAssignment,
  setEmployeeLanguages, subscribeToLeadRequests, timeAgo, LANGUAGE_CHOICES,
  type PoolSummary, type LeadRequest, type PoolAgent, type PoolRangeRow,
} from '../../api/leadPool';
import { LeadRequestQueue } from './LeadRequestQueue';
import { ImportLeadsModal } from './ImportLeadsModal';
import './leadPool.css';

type Tab = 'overview' | 'requests' | 'agents' | 'settings';
const fmt = (n: number | undefined) => (n ?? 0).toLocaleString('en-IN');

const RangeBars: React.FC<{ rows: PoolRangeRow[]; empty: string }> = ({ rows, empty }) => {
  const max = Math.max(1, ...rows.map(r => r.unassigned));
  if (!rows.some(r => r.unassigned > 0)) return <div className="lp-empty">{empty}</div>;
  return (
    <div className="lp-bars">
      {rows.map(r => (
        <div className="lp-bar" key={r.label}>
          <span className="lp-bar-label" title={r.label}>{r.label}</span>
          <div className="lp-bar-track"><div className="lp-bar-fill" style={{ width: `${(r.unassigned / max) * 100}%` }} /></div>
          <span className="lp-bar-val">{fmt(r.unassigned)}</span>
        </div>
      ))}
    </div>
  );
};

/** Manager and HR: the unassigned pool, requests, agents and assignment rules. */
export const LeadPoolWorkspace: React.FC<{ initialTab?: Tab }> = ({ initialTab = 'overview' }) => {
  const { showToast } = useApp();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [summary, setSummary] = useState<PoolSummary | null>(null);
  const [pending, setPending] = useState<LeadRequest[]>([]);
  const [recent, setRecent] = useState<LeadRequest[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [langFilter, setLangFilter] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [s, p, r] = await Promise.all([loadPoolSummary(), listLeadRequests('pending'), listLeadRequests('recent', 30)]);
      setSummary(s); setPending(p); setRecent(r.filter(x => x.status !== 'PENDING')); setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The lead pool could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => subscribeToLeadRequests(() => { void refresh(); }), [refresh]);
  useEffect(() => { setTab(initialTab); }, [initialTab]);

  const act = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    try { showToast(await fn(), 'success'); await refresh(); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Action failed.', 'error'); }
    finally { setBusy(null); }
  };

  const t = summary?.totals;
  const agents = useMemo(() => {
    const list = summary?.agents ?? [];
    return langFilter ? list.filter(a => a.languages.includes(langFilter) || a.languages.length === 0) : list;
  }, [summary, langFilter]);
  const languageCards = summary?.byLanguage ?? [];
  const agentsByLanguage = (lang: string) => (summary?.agents ?? []).filter(a => a.eligible && (a.languages.includes(lang))).length;

  if (loading) return <div className="lp-page"><div className="lp-empty">Loading the lead pool…</div></div>;

  return (
    <div className="lp-page">
      <div className="lp-head">
        <div>
          <h1>Lead pool</h1>
          <p>Uploaded leads wait here unassigned. They are shared out automatically by language, up to each agent’s fresh-lead target. Extra leads go out only through requests.</p>
        </div>
        <div className="lp-actions">
          <button className="btn btn-secondary btn-sm" onClick={() => refresh()} aria-label="Refresh"><RefreshCw size={14} /> Refresh</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy || !!error} onClick={() => act('recycle', async () => {
            const r = await recycleLeads(); return `${fmt(r.recycled)} untouched leads returned to the pool.`;
          })}><RotateCcw size={14} /> {busy === 'recycle' ? 'Recycling…' : 'Recycle untouched'}</button>
          <button className="btn btn-secondary btn-sm" disabled={!!busy || !!error} onClick={() => act('assign', async () => {
            const r = await runAssignment(); return `${fmt(r.assigned)} leads assigned. ${fmt(r.unassignedRemaining)} still in the pool.`;
          })}><Zap size={14} /> {busy === 'assign' ? 'Assigning…' : 'Run assignment now'}</button>
          <button className="btn btn-primary btn-sm" onClick={() => setUploading(true)} disabled={!!error}><Upload size={14} /> Upload leads</button>
        </div>
      </div>

      {error && <div className="lp-note is-error" role="alert">{error}</div>}

      {summary && (
        <>
          <div className="lp-kpis">
            {[
              { label: 'In pool (unassigned)', value: t?.unassigned, cls: 'kpi-c-teal', go: 'overview' as Tab },
              { label: 'Fresh with agents', value: t?.assignedFresh, cls: 'kpi-c-blue', go: 'agents' as Tab },
              { label: 'Assigned today', value: t?.assignedToday, cls: 'kpi-c-navy', go: 'agents' as Tab },
              { label: 'Returned today', value: t?.recycledToday, cls: 'kpi-c-purple', go: 'settings' as Tab },
              { label: 'Pending requests', value: t?.pendingRequests, cls: (t?.pendingRequests ?? 0) > 0 ? 'kpi-c-red' : 'kpi-c-orange', go: 'requests' as Tab },
            ].map(k => (
              <button key={k.label} type="button" className={`kpi-card-legacy kpi-card-ref ${k.cls} ${tab === k.go ? 'is-active' : ''}`} onClick={() => setTab(k.go)}>
                <div className="kpi-card-num">{fmt(k.value)}</div>
                <div className="kpi-card-label">{k.label}</div>
              </button>
            ))}
          </div>

          <div className="lp-tabs" role="tablist">
            {([['overview', 'Pool by language'], ['requests', 'Lead requests'], ['agents', 'Agents'], ['settings', 'Rules & uploads']] as [Tab, string][]).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={`lp-tab ${tab === id ? 'is-active' : ''}`} onClick={() => setTab(id)}>
                {label}{id === 'requests' && pending.length > 0 && <span className="lp-count">{pending.length}</span>}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <>
              <div className="lp-lang-grid">
                {languageCards.length === 0 && <div className="lp-empty">The pool is empty. Upload a leads file to start.</div>}
                {languageCards.map(l => {
                  const helpers = agentsByLanguage(l.language);
                  return (
                    <button key={l.language} type="button"
                      className={`lp-lang ${l.unassigned === 0 ? 'is-empty' : l.unassigned < 50 ? 'is-low' : ''} ${langFilter === l.language ? 'is-active' : ''}`}
                      onClick={() => { setLangFilter(l.language === 'Not set' ? null : l.language); setTab('agents'); }}>
                      <span className="lp-lang-name"><span>{l.language}</span>{l.unassigned === 0 ? <span className="badge badge-danger">Empty</span> : l.unassigned < 50 ? <span className="badge badge-leave">Low</span> : null}</span>
                      <span className="lp-lang-num">{fmt(l.unassigned)}</span>
                      <span className="lp-lang-sub">in pool · {fmt(l.assignedFresh)} fresh with agents</span>
                      {l.language !== 'Not set' && <span className="lp-lang-sub">{helpers} active agent{helpers === 1 ? '' : 's'} speak it</span>}
                    </button>
                  );
                })}
              </div>
              {pending.length > 0 && (
                <div className="lp-card">
                  <h2>Waiting for you</h2>
                  <p>Requests are checked against the pool counts above.</p>
                  <LeadRequestQueue requests={pending.slice(0, 3)} languages={languageCards} totalUnassigned={t?.unassigned ?? 0} onDecided={refresh} compact />
                  {pending.length > 3 && <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} onClick={() => setTab('requests')}>See all {pending.length}</button>}
                </div>
              )}
              <div className="lp-grid-2">
                <div className="lp-card"><h2>By source</h2><p>Unassigned leads per upload source.</p><RangeBars rows={summary.bySource} empty="No unassigned leads." /></div>
                <div className="lp-card"><h2>By investment range</h2><p>From the file’s investment or budget column.</p><RangeBars rows={summary.byBracket} empty="No unassigned leads." /></div>
                <div className="lp-card"><h2>By age</h2><p>How long leads have waited in the pool.</p><RangeBars rows={summary.byAge} empty="No unassigned leads." /></div>
              </div>
            </>
          )}

          {tab === 'requests' && (
            <div className="lp-grid-2" style={{ alignItems: 'start' }}>
              <div className="lp-card">
                <h2>Waiting ({pending.length})</h2>
                <p>Assign from the pool or reject with a reason. The requester is told straight away.</p>
                <LeadRequestQueue requests={pending} languages={languageCards} totalUnassigned={t?.unassigned ?? 0} onDecided={refresh} />
              </div>
              <div className="lp-card">
                <h2>Recently decided</h2>
                <p>The last 30 decisions.</p>
                <LeadRequestQueue requests={recent} languages={languageCards} totalUnassigned={t?.unassigned ?? 0} onDecided={refresh} />
              </div>
            </div>
          )}

          {tab === 'agents' && (
            <AgentsTable agents={agents} filter={langFilter} onClearFilter={() => setLangFilter(null)} onChanged={refresh} />
          )}

          {tab === 'settings' && <SettingsPanel summary={summary} onSaved={refresh} />}
        </>
      )}

      {uploading && <ImportLeadsModal onClose={() => setUploading(false)} onImported={() => { void refresh(); }} />}
    </div>
  );
};

const AgentsTable: React.FC<{ agents: PoolAgent[]; filter: string | null; onClearFilter: () => void; onChanged: () => void }> = ({ agents, filter, onClearFilter, onChanged }) => {
  const { showToast } = useApp();
  const [editing, setEditing] = useState<string | null>(null);
  const [langs, setLangs] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = (a: PoolAgent) => { setEditing(a.employeeId); setLangs(a.languages); setTarget(String(a.target)); };
  const save = async (a: PoolAgent) => {
    setSaving(true);
    try {
      await setEmployeeLanguages(a.employeeId, langs);
      const t = Number(target);
      await setAgentAssignment(a.employeeId, a.paused, Number.isFinite(t) && target !== '' ? t : null);
      showToast(`Saved ${a.name}.`, 'success'); setEditing(null); onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'Could not save.', 'error'); }
    finally { setSaving(false); }
  };
  const togglePause = async (a: PoolAgent) => {
    try { await setAgentAssignment(a.employeeId, !a.paused, a.target); showToast(a.paused ? `${a.name} will get leads again.` : `${a.name} is paused; no new leads.`, 'info'); onChanged(); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Could not change.', 'error'); }
  };

  return (
    <div className="lp-card">
      <h2>Agents who receive leads</h2>
      <p>Employees and team leaders. Languages decide which pool leads they get; an agent with no languages can get any lead. People on approved leave, paused or deactivated get none.</p>
      {filter && <div className="lp-note" style={{ marginBottom: 10 }}>Showing agents for <strong>{filter}</strong> (and agents with no languages set). <button className="btn btn-secondary btn-sm" onClick={onClearFilter}>Show all</button></div>}
      <div className="lp-table-wrap">
        <table className="data-table">
          <thead><tr><th>Agent</th><th>Languages</th><th>Fresh leads</th><th>Today</th><th>Status</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {agents.length === 0 && <tr><td colSpan={6}><div className="lp-empty">No agents found. Agents need an employee or team leader login.</div></td></tr>}
            {agents.map(a => (
              <tr key={a.employeeId}>
                <td>
                  <strong>{a.name}</strong>
                  <div className="lp-muted">{a.role === 'team_lead' ? 'Team leader' : 'Employee'}{a.teamName ? ` · ${a.teamName}` : ''}{a.teamHeadName && a.role !== 'team_lead' ? ` · TL ${a.teamHeadName}` : ''}</div>
                </td>
                <td>
                  {editing === a.employeeId ? (
                    <div className="lp-chips">
                      {LANGUAGE_CHOICES.map(l => (
                        <button key={l} type="button" className={`lp-chip ${langs.includes(l) ? 'is-on' : ''}`} aria-pressed={langs.includes(l)}
                          onClick={() => setLangs(p => p.includes(l) ? p.filter(x => x !== l) : [...p, l])}>{l}</button>
                      ))}
                    </div>
                  ) : a.languages.length ? <div className="lp-chips">{a.languages.map(l => <span key={l} className="lp-chip">{l}</span>)}</div>
                    : <span className="lp-muted">Any language</span>}
                </td>
                <td>
                  {editing === a.employeeId ? (
                    <label className="lp-muted">Target <input className="form-input" type="number" min={0} max={1000} value={target} onChange={e => setTarget(e.target.value)} style={{ width: 80 }} /></label>
                  ) : (
                    <><strong>{fmt(a.openFresh)}</strong> <span className="lp-muted">/ {a.target}</span></>
                  )}
                </td>
                <td>{fmt(a.assignedToday)}</td>
                <td>{a.eligible ? <span className="badge badge-active">Receiving</span> : <span className="badge badge-inactive" title={a.ineligibleReason ?? ''}>{a.ineligibleReason}</span>}</td>
                <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                  {editing === a.employeeId ? (
                    <>
                      <button className="btn btn-secondary btn-sm" onClick={() => setEditing(null)} disabled={saving}>Cancel</button>{' '}
                      <button className="btn btn-primary btn-sm" onClick={() => save(a)} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
                    </>
                  ) : (
                    <>
                      <button className="btn btn-secondary btn-sm" onClick={() => startEdit(a)} aria-label={`Edit ${a.name}`}><Pencil size={13} /> Edit</button>{' '}
                      <button className="btn btn-secondary btn-sm" onClick={() => togglePause(a)} aria-label={a.paused ? `Resume ${a.name}` : `Pause ${a.name}`}>
                        {a.paused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const SettingsPanel: React.FC<{ summary: PoolSummary; onSaved: () => void }> = ({ summary, onSaved }) => {
  const { showToast } = useApp();
  const [form, setForm] = useState(summary.settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(summary.settings); }, [summary.settings]);
  const save = async () => {
    setSaving(true);
    try { await saveAssignmentSettings(form); showToast('Assignment rules saved.', 'success'); onSaved(); }
    catch (e) { showToast(e instanceof Error ? e.message : 'Could not save.', 'error'); }
    finally { setSaving(false); }
  };
  return (
    <div className="lp-grid-2" style={{ alignItems: 'start' }}>
      <div className="lp-card">
        <h2>Assignment rules</h2>
        <p>Runs after every upload, when you press “Run assignment now”, and at 9:00 every working morning if scheduling is enabled in the database.</p>
        <div className="lp-form">
          <div className="lp-form-row">
            <label>Fresh leads each agent holds
              <input className="form-input" type="number" min={1} max={1000} value={form.fresh_target}
                onChange={e => setForm({ ...form, fresh_target: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })} />
            </label>
            <label>Return untouched leads after (days)
              <input className="form-input" type="number" min={1} max={60} value={form.recycle_days}
                onChange={e => setForm({ ...form, recycle_days: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} />
            </label>
          </div>
          <label className="lp-switch"><input type="checkbox" checked={form.auto_enabled} onChange={e => setForm({ ...form, auto_enabled: e.target.checked })} /> Assign automatically after each upload</label>
          <label className="lp-switch"><input type="checkbox" checked={form.include_team_leads} onChange={e => setForm({ ...form, include_team_leads: e.target.checked })} /> Team leaders also receive leads</label>
          <div className="lp-note">Agents who speak a lead’s language get it first. Leads with no language go to anyone. Deactivated agents’ untouched leads go back to the pool at the next recycle.</div>
          <div><button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save rules'}</button>{' '}
            <span className="lp-muted">Last changed {timeAgo(summary.settings.updated_at)}</span></div>
        </div>
      </div>
      <div className="lp-card">
        <h2>Recent uploads</h2>
        <p>The last 10 files added to the pool.</p>
        {summary.recentBatches.length === 0 ? <div className="lp-empty">No uploads yet.</div> : (
          <div className="lp-table-wrap">
            <table className="data-table" style={{ minWidth: 480 }}>
              <thead><tr><th>File</th><th>Added</th><th>Skipped</th><th>When</th></tr></thead>
              <tbody>
                {summary.recentBatches.map(b => (
                  <tr key={b.id}>
                    <td><strong>{b.fileName || b.source}</strong><div className="lp-muted">{b.source} · {b.uploadedBy}</div></td>
                    <td>{fmt(b.imported)}</td><td>{fmt(b.skipped)}</td><td>{timeAgo(b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
