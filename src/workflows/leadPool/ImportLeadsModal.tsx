import React, { useState } from 'react';
import { FileUp, X, Download, CheckCircle2 } from 'lucide-react';
import { useApp } from '../../state/store';
import { importLeads, LANGUAGE_CHOICES, type ImportResult } from '../../api/leadPool';
import { parseLeadSheet, downloadCsv, COLUMN_LABELS, type ParsedSheet, type LeadColumn } from './parseLeadSheet';
import './leadPool.css';

interface Props { onClose: () => void; onImported?: (result: ImportResult) => void }

/** Manager / HR upload: file → check columns → import into the pool → auto-assign. */
export const ImportLeadsModal: React.FC<Props> = ({ onClose, onImported }) => {
  const { showToast } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [source, setSource] = useState('');
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(''); setResult(null); setFile(f); setParsed(null);
    try {
      const sheet = await parseLeadSheet(f);
      setParsed(sheet);
      if (!source) setSource(f.name.replace(/\.[^.]+$/, '').slice(0, 60));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    }
  };

  const upload = async () => {
    if (!parsed || !file) return;
    setBusy(true); setError(''); setProgress([0, parsed.rows.length]);
    try {
      const res = await importLeads(file.name, source.trim() || 'Bulk upload', language || null, parsed.rows,
        (done, total) => setProgress([done, total]));
      setResult(res);
      onImported?.(res);
      showToast(`${res.imported} leads added to the pool${res.assignment ? `, ${res.assignment.assigned} assigned automatically` : ''}.`, 'success');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const step = result ? 3 : parsed ? 2 : 1;
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="lp-import-title" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="lp-modal">
        <div className="lp-modal-head">
          <div>
            <h2 id="lp-import-title">Upload leads to the pool</h2>
            <p>Leads go into the unassigned pool and are shared out automatically by language.</p>
          </div>
          <button className="lp-icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="lp-modal-body">
          <div className="lp-steps" aria-label="Progress">
            <span className={step >= 1 ? 'is-on' : ''}>1. Choose file</span>
            <span className={step >= 2 ? 'is-on' : ''}>2. Check columns</span>
            <span className={step >= 3 ? 'is-on' : ''}>3. Done</span>
          </div>

          {!result && (
            <label className="lp-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer', borderStyle: 'dashed', textAlign: 'center' }}>
              <FileUp size={28} color="var(--stocketics-blue-600)" />
              <strong>{file ? file.name : 'Choose an Excel or CSV file'}</strong>
              <span className="lp-muted">Needs a mobile number column. Name, language, city, source and email are read if present.</span>
              <input type="file" accept=".xlsx,.xls,.csv,.tsv" style={{ display: 'none' }} onChange={e => pick(e.target.files?.[0])} disabled={busy} />
            </label>
          )}

          {parsed && !result && (
            <>
              {parsed.missingPhone ? (
                <div className="lp-note is-error">No mobile number column was found. Add a column named “Mobile” and choose the file again.</div>
              ) : (
                <div className="lp-note">
                  <strong>{parsed.totalRows.toLocaleString('en-IN')} rows found.</strong> Columns read:{' '}
                  {(Object.keys(parsed.columns) as LeadColumn[]).map(k => `${COLUMN_LABELS[k]} ← “${parsed.columns[k]}”`).join(', ')}.
                  {!parsed.columns.language && ' No language column — choose a language below or leave it blank.'}
                </div>
              )}
              <div className="lp-form">
                <div className="lp-form-row">
                  <label>Source name
                    <input className="form-input" value={source} onChange={e => setSource(e.target.value)} placeholder="e.g. Facebook – Dec campaign" maxLength={80} />
                  </label>
                  <label>Language for rows without one
                    <select className="form-select" value={language} onChange={e => setLanguage(e.target.value)}>
                      <option value="">Not set (any agent)</option>
                      {LANGUAGE_CHOICES.map(l => <option key={l}>{l}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              {progress && busy && (
                <div className="lp-bar" aria-live="polite">
                  <span className="lp-bar-label">Uploading…</span>
                  <div className="lp-bar-track"><div className="lp-bar-fill" style={{ width: `${(progress[0] / Math.max(progress[1], 1)) * 100}%` }} /></div>
                  <span className="lp-bar-val">{Math.round((progress[0] / Math.max(progress[1], 1)) * 100)}%</span>
                </div>
              )}
            </>
          )}

          {result && (
            <div className="lp-form">
              <div className="lp-note" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <CheckCircle2 size={18} color="var(--success)" style={{ flex: 'none', marginTop: 1 }} />
                <div>
                  <strong>{result.imported.toLocaleString('en-IN')} leads added to the pool.</strong>{' '}
                  {result.assignment
                    ? `${result.assignment.assigned.toLocaleString('en-IN')} were assigned straight away; ${result.assignment.unassignedRemaining.toLocaleString('en-IN')} are waiting in the pool.`
                    : 'Automatic assignment is switched off, so they are all waiting in the pool.'}
                </div>
              </div>
              {result.skipped > 0 && (
                <div className="lp-note is-warn" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span>{result.skipped.toLocaleString('en-IN')} rows were skipped (duplicates, existing clients or bad numbers).</span>
                  <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv(`skipped-${file?.name ?? 'leads'}.csv`, ['Data row', 'Mobile', 'Name', 'Reason'],
                    result.skipReport.map(s => [s.row, s.phone, s.name, s.reason]))}>
                    <Download size={14} /> Skipped rows
                  </button>
                </div>
              )}
            </div>
          )}
          {error && <div className="lp-note is-error" role="alert">{error}</div>}
        </div>
        <div className="lp-modal-foot">
          {result ? (
            <>
              <button className="btn btn-secondary" onClick={() => { setResult(null); setParsed(null); setFile(null); }}>Upload another file</button>
              <button className="btn btn-primary" onClick={onClose}>Done</button>
            </>
          ) : (
            <>
              <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn btn-primary" onClick={upload} disabled={!parsed || parsed.missingPhone || busy || parsed.totalRows === 0}>
                {busy ? 'Uploading…' : `Upload ${parsed ? parsed.totalRows.toLocaleString('en-IN') : ''} leads`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
