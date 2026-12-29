import { useMemo, useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { leadLanguages, leadPhoneKey, normalizeLeadLanguage } from '../../utils/leadLanguages';
import { leadLanguageForState, normalizeLeadState } from '../../utils/leadStates';
import { call, count, errorText, refresh, table, toast, useData, when } from '../core';
import { DataTable, Dialog, Kpis, Note, Tabs } from '../ui';

type Row = { sheet: string; at: number; cells: string[] };
type Sheet = { name: string; head: string[]; rows: Row[] };
const TARGETS = [{ key: 'name', label: 'Name', need: true, match: /^(client|customer|lead|full|contact)?name$/ }, { key: 'phone', label: 'Mobile number', need: true, match: /^(phone|mobile|contact)(number|no|phone|1)?$/ }, { key: 'language', label: 'Language', match: /^(preferred|lead|spoken)?lang(uage)?$/ }, { key: 'state', label: 'State', match: /^(state|region)(name)?$/ }, { key: 'city', label: 'City', match: /^(city|location)$/ }, { key: 'email', label: 'Email', match: /^email(id|address)?$/ }, { key: 'source', label: 'Source', match: /^(lead)?(source|vendor|campaign)$/ }, { key: 'description', label: 'Notes', match: /^(description|notes?|remarks?|comments?)$/ }] as const;
type Map_ = Record<string, number>;
interface Upload { id: string; file_name: string; sheet_name: string; imported: number; duplicates: number; invalid: number; uploaded_by: string | null; uploaded_at: string; languages: Record<string, number> }

async function readFile(file: File) {
  if (file.size > 12_000_000) throw new Error('Choose a file smaller than 12 MB.');
  const bytes = await file.arrayBuffer(); const XLSX = await import('xlsx');
  const book = XLSX.read(bytes, { type: 'array', raw: true, codepage: 65001 });
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const sheets: Sheet[] = book.SheetNames.flatMap(name => { const s = book.Sheets[name]; if (!s?.['!ref']) return [];
    const top = XLSX.utils.decode_range(s['!ref']).s.r; const grid = XLSX.utils.sheet_to_json<unknown[]>(s, { header: 1, raw: false, defval: '', blankrows: true }).map(r => r.map(c => String(c ?? '').trim()));
    const rows = grid.slice(1).map((cells, i) => ({ sheet: name, at: top + i + 2, cells })).filter(r => r.cells.some(Boolean));
    return rows.length ? [{ name, head: grid[0].map((h, i) => h || `Column ${i + 1}`), rows }] : []; });
  if (!sheets.length) throw new Error('No rows were found in this file.');
  if (sheets.some(s => s.rows.length > 5000)) throw new Error('Use up to 5,000 rows in each sheet.');
  return { name: file.name, digest, sheets };
}
const guess = (head: string[]): Map_ => Object.fromEntries(TARGETS.map(t => [t.key, head.findIndex(h => t.match.test(h.toLowerCase().replace(/[^a-z0-9]/g, '')))]));

export function ImportLeads({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'new' | 'history'>('new'); const [file, setFile] = useState<Awaited<ReturnType<typeof readFile>>>(); const [pick, setPick] = useState(0); const [map, setMap] = useState<Map_>({}); const [language, setLanguage] = useState(''); const [source, setSource] = useState('');
  const [known, setKnown] = useState<Set<string>>(); const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [result, setResult] = useState(''); const input = useRef<HTMLInputElement>(null);
  const history = useData(() => table<Upload>('lead_upload_batches', 'uploaded_at', 'id,file_name,sheet_name,imported,duplicates,invalid,uploaded_by,uploaded_at,languages'), []);
  const sheet = file?.sheets[pick];
  const choose = (i: number, f = file) => { setPick(i); setMap(guess(f!.sheets[i].head)); setKnown(undefined); setResult(''); };
  const open = async (f?: File) => { if (!f) return; setBusy('Reading the file'); setError(''); setFile(undefined); setResult(''); try { const next = await readFile(f); setFile(next); choose(0, next); } catch (reason) { setError(errorText(reason)); } setBusy(''); };
  const rows = useMemo(() => { if (!sheet) return []; const seen = new Set<string>(); const at = (r: Row, k: string) => map[k] >= 0 ? r.cells[map[k]] ?? '' : '';
    return sheet.rows.map(r => { const phone = leadPhoneKey(at(r, 'phone')), name = at(r, 'name'), state = normalizeLeadState(at(r, 'state')); const lang = normalizeLeadLanguage(at(r, 'language')) || leadLanguageForState(state) || normalizeLeadLanguage(sheet.name) || language;
      const problem = !name || name.length > 200 ? 'No name' : !/^[6-9]\d{9}$/.test(phone) ? 'Wrong number' : seen.has(phone) ? 'Repeated in file' : known?.has(phone) ? 'Already in CRM' : !lang ? 'No language' : ''; if (phone) seen.add(phone);
      return { r, name, phone, lang, state, city: at(r, 'city'), email: at(r, 'email'), source: at(r, 'source') || source.trim(), description: at(r, 'description'), problem }; }); }, [sheet, map, language, source, known]);
  const tally = (p: string) => rows.filter(r => r.problem === p).length; const ready = tally(''); const mapped = map.name >= 0 && map.phone >= 0;
  const checkNumbers = async () => { setBusy('Checking for duplicates'); setError(''); try { const phones = [...new Set(rows.map(r => r.phone).filter(p => /^[6-9]\d{9}$/.test(p)))]; const found = new Set<string>(); for (let i = 0; i < phones.length; i += 1000) for (const x of await call<{ phone_key: string }[]>('check_lead_upload_phones', { phones: phones.slice(i, i + 1000) }) ?? []) found.add(x.phone_key); setKnown(found); } catch (reason) { setError(errorText(reason)); } setBusy(''); };
  const save = async () => { if (!file || !sheet) return; setBusy('Adding leads'); setError(''); try {
    const send = rows.filter(r => r.problem !== 'No language').map(r => ({ name: r.name, phone: r.phone, email: r.email, city: r.city, source: r.source, description: r.description, language: r.lang, state: r.state, service: '', investment: '', leadCode: '', sourceRow: r.r.at, sourceColumns: sheet.head.map((label, i) => ({ label, value: r.r.cells[i] ?? '' })) }));
    const done = await call<{ repeated: boolean; imported: number; duplicates: number; invalid: number }>('confirm_lead_upload', { upload_name: file.name, upload_key: file.digest, worksheet: sheet.name, range_start: 2, range_end: Math.max(...send.map(r => r.sourceRow)), language_selection: '', upload_rows: send });
    if (done.repeated) throw new Error('This sheet was already imported. Its leads are in the CRM.');
    setResult(`${count(done.imported)} leads added, ${count(done.duplicates)} duplicates and ${count(done.invalid)} invalid rows skipped.`); toast('Leads added to the unassigned pool.'); refresh(); } catch (reason) { setError(errorText(reason)); } setBusy(''); };
  return <Dialog title="Import leads" lead="From an Excel or CSV file into the unassigned pool" wide onClose={() => !busy && onClose()}><div className="dlg-body"><Tabs value={tab} onChange={setTab} items={[{ id: 'new', label: 'New import' }, { id: 'history', label: 'Import history' }]} />
    {tab === 'history' ? <DataTable<Upload> name="Import history" id={u => u.id} rows={history.data} loading={history.loading} error={history.error} date={u => u.uploaded_at} empty="No imports yet" columns={[{ key: 'file_name', label: 'File', render: u => <><strong>{u.file_name}</strong><small>{u.sheet_name}</small></> }, { key: 'imported', label: 'Added', right: true }, { key: 'duplicates', label: 'Duplicates', right: true }, { key: 'invalid', label: 'Invalid', right: true }, { key: 'uploaded_by', label: 'By' }, { key: 'uploaded_at', label: 'When', render: u => when(u.uploaded_at) }]} /> : <>
      {error && <Note tone="bad">{error}</Note>}{result && <Note tone="ok">{result} Go to Allocate to hand them out.</Note>}
      <div className="doc"><span className="grow">{file ? <><strong>{file.name}</strong><br /><span className="muted">{count(file.sheets.reduce((n, s) => n + s.rows.length, 0))} rows in {file.sheets.length} {file.sheets.length === 1 ? 'sheet' : 'sheets'}</span></> : 'The first row must hold the column names. Name and mobile number are needed.'}</span><input ref={input} hidden type="file" accept=".xlsx,.xls,.csv" onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} /><button className="btn" disabled={!!busy} onClick={() => input.current?.click()}><FileUp size={16} />{file ? 'Choose another' : 'Choose file'}</button></div>
      {sheet && <>{file!.sheets.length > 1 && <label className="field"><span>Sheet</span><select className="input" value={pick} onChange={e => choose(Number(e.target.value))}>{file!.sheets.map((s, i) => <option key={s.name} value={i}>{s.name} ({count(s.rows.length)})</option>)}</select></label>}
        <section><h3>Match the columns</h3><div className="grid3">{TARGETS.map(t => <label key={t.key} className="field"><span>{t.label}{'need' in t && <em> *</em>}</span><select className="input" value={map[t.key]} onChange={e => { setMap({ ...map, [t.key]: Number(e.target.value) }); setKnown(undefined); }}><option value={-1}>Not in this file</option>{sheet.head.map((h, i) => <option key={i} value={i}>{h}</option>)}</select></label>)}
          <label className="field"><span>Language when missing</span><select className="input" value={language} onChange={e => setLanguage(e.target.value)}><option value="">Leave these rows out</option>{leadLanguages.map(l => <option key={l}>{l}</option>)}</select></label><label className="field"><span>Source when missing</span><input className="input" value={source} onChange={e => setSource(e.target.value)} /></label></div></section>
        {!mapped ? <Note tone="warn">Choose which columns hold the name and the mobile number.</Note> : <><Kpis items={[{ label: known ? 'Ready to add' : 'Look valid', value: count(ready), tone: 'now' }, { label: 'Already in CRM', value: known ? count(tally('Already in CRM')) : 'Not checked' }, { label: 'Repeated in file', value: count(tally('Repeated in file')) }, { label: 'Invalid', value: count(tally('No name') + tally('Wrong number')) }, { label: 'No language', value: count(tally('No language')), tone: tally('No language') ? 'warn' : undefined }]} />
          <DataTable name="Import preview" id={r => String(r.r.at)} rows={rows} empty="No rows" filters={[{ key: 'problem', label: 'Check', options: [{ value: 'ok', label: 'Ready' }, { value: 'bad', label: 'Skipped' }], match: (r, v) => (v === 'ok') === !r.problem }]} columns={[{ key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'lang', label: 'Language' }, { key: 'state', label: 'State' }, { key: 'problem', label: 'Check', render: r => <span className={`badge ${r.problem ? 'warn' : 'ok'}`}>{r.problem || 'Ready'}</span> }]} /></>}</>}</>}</div>
    {tab === 'new' && <div className="dlg-foot"><button className="btn" disabled={!!busy} onClick={onClose}>Close</button>{!known ? <button className="btn primary" disabled={!!busy || !mapped || !ready} onClick={() => void checkNumbers()}>{busy && <Loader2 size={15} className="spin" />}{busy || 'Check for duplicates'}</button> : <button className="btn primary" disabled={!!busy || !ready || !!result} onClick={() => void save()}>{busy && <Loader2 size={15} className="spin" />}{busy || `Add ${count(ready)} leads`}</button>}</div>}</Dialog>;
}
