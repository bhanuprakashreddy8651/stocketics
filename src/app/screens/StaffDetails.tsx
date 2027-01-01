import { useState, type FormEvent } from 'react';
import { FileCheck2, FileUp, Loader2, Lock } from 'lucide-react';
import { call, check, db, personName, toast, errorText, useAction, useData, useMe, when } from '../core';
import { openForm, type FieldSpec, type Values } from '../forms';
import { Badge, Card, Facts, Failed, Fields, Note, Skeleton } from '../ui';

interface Saved { father_name: string; personal_email: string; blood_group: string; address: string; city: string; state: string; pincode: string; emergency_name: string; emergency_relation: string; emergency_phone: string; qualification: string; institute: string; passed_year: string; aadhaar_last4: string; pan_last4: string; aadhaar_path: string; pan_path: string; locked: boolean; submitted_at: string | null; change_note: string | null; updated_by_name: string; updated_at: string }
type Kind = 'aadhaar' | 'pan';
const PARTS: { title: string; fields: FieldSpec[] }[] = [
  { title: 'Personal', fields: [{ name: 'father_name', label: 'Father\u2019s or mother\u2019s name' }, { name: 'personal_email', label: 'Personal email', type: 'email' }, { name: 'blood_group', label: 'Blood group', type: 'select', options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] }, { name: 'address', label: 'Home address', type: 'textarea', required: true }, { name: 'city', label: 'City', required: true }, { name: 'state', label: 'State', required: true }, { name: 'pincode', label: 'PIN code', required: true }] },
  { title: 'Emergency contact', fields: [{ name: 'emergency_name', label: 'Name', required: true }, { name: 'emergency_relation', label: 'Relation', required: true }, { name: 'emergency_phone', label: 'Mobile number', type: 'tel', required: true }] },
  { title: 'Education', fields: [{ name: 'qualification', label: 'Highest qualification', required: true }, { name: 'institute', label: 'College or university', required: true }, { name: 'passed_year', label: 'Year of passing', required: true }] },
];
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
async function upload(employee: string, kind: Kind, file: File) {
  const end = TYPES[file.type]; if (!end) throw new Error('Choose a PDF, JPG or PNG file.'); if (file.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB. Choose a smaller one.');
  const path = `${employee}/${kind}/${crypto.randomUUID()}.${end}`; const { error } = await db().storage.from('staff-documents').upload(path, file, { contentType: file.type }); if (error) throw new Error(`Upload failed: ${error.message}`); return path;
}
/** The tab opens during the click, so the browser does not block it, and the link stops working after two minutes. */
async function show(employee: string, kind: Kind) {
  const tab = window.open('', '_blank');
  try { const path = await call<string>('open_staff_document', { p_employee: employee, p_kind: kind }); const { data, error } = await db().storage.from('staff-documents').createSignedUrl(path, 120); if (error) throw new Error('This file could not be opened.'); if (tab) { tab.opener = null; tab.location.href = data.signedUrl; } else throw new Error('Allow pop-ups for the CRM to open documents.'); }
  catch (reason) { tab?.close(); toast(errorText(reason), { bad: true }); }
}
function Card4({ kind, value, path, set }: { kind: Kind; value: string; path: string; set: (v: Values) => void; }) {
  const name = kind === 'pan' ? 'PAN' : 'Aadhaar'; const [file, setFile] = useState('');
  return <div className="fields"><label className="field"><span>{name}, last 4 only<em aria-hidden> *</em></span><input className="input" required maxLength={4} autoComplete="off" inputMode={kind === 'pan' ? 'text' : 'numeric'} placeholder={kind === 'pan' ? '234F' : '1234'} value={value} onChange={e => set({ [`${kind}_last4`]: e.target.value })} /></label>
    <label className="field"><span>{name} card<em aria-hidden> *</em></span><input className="input" type="file" accept=".pdf,.jpg,.jpeg,.png" required={!path} onChange={e => { const f = e.target.files?.[0]; setFile(f?.name ?? ''); set({ [`${kind}_file`]: f }); }} /><small>{path && !file ? 'Already added. Choose a file only to replace it.' : 'PDF, JPG or PNG, up to 5 MB'}</small></label></div>;
}
function DetailsForm({ employee, saved, own, done }: { employee: string; saved: Saved | null; own: boolean; done?: () => void }) {
  const [v, set] = useState<Values>(() => ({ ...(saved ?? {}) })); const { act, busy } = useAction(); const merge = (x: Values) => set(old => ({ ...old, ...x }));
  const save = async (e: FormEvent) => { e.preventDefault(); if (await act(async () => { const files = { aadhaar_path: v.aadhaar_file ? await upload(employee, 'aadhaar', v.aadhaar_file) : v.aadhaar_path, pan_path: v.pan_file ? await upload(employee, 'pan', v.pan_file) : v.pan_path };
    const { aadhaar_file: _a, pan_file: _p, ...details } = v; await call('save_staff_profile', { p_employee: employee, p_details: { ...details, ...files } }); }, 'Profile saved.')) done?.(); };
  return <form className="stack" onSubmit={e => void save(e)}>{own && <Note>Check everything before you save. After that, only HR can change it.</Note>}{PARTS.map(p => <fieldset key={p.title} className="part"><legend>{p.title}</legend><Fields specs={p.fields} values={v} set={set} /></fieldset>)}
    <fieldset className="part"><legend>Identity documents</legend><p className="muted small">Never type the full number. Only you and HR can open these files, and each opening is recorded.</p><Card4 kind="aadhaar" value={v.aadhaar_last4 ?? ''} path={v.aadhaar_path ?? ''} set={merge} /><Card4 kind="pan" value={v.pan_last4 ?? ''} path={v.pan_path ?? ''} set={merge} /></fieldset>
    <div className="row"><button className="btn primary" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <FileUp size={15} />}Save profile</button>{done && <button type="button" className="btn" disabled={busy} onClick={done}>Cancel</button>}</div></form>;
}
export function StaffDetails({ employee, card }: { employee: string; card?: boolean }) {
  const me = useMe(); const own = employee === me.employeeId; const office = ['hr', 'admin'].includes(me.role); const [editing, setEditing] = useState(false); const { act, busy } = useAction();
  const p = useData(async () => { const { data, error } = await db().from('employee_profiles').select('*').eq('employee_id', employee).maybeSingle(); check(error); return data as Saved | null; }, [employee]); const s = p.data;
  const body = p.error ? <Failed error={p.error} retry={p.reload} /> : p.loading ? <Skeleton lines={5} /> : editing || (own && !s?.locked) ? <DetailsForm key={s?.updated_at ?? 'new'} employee={employee} saved={s ?? null} own={own && !office} done={editing ? () => setEditing(false) : undefined} />
    : !s ? <Note tone="warn">Not filled in yet. {own ? '' : 'They are asked to do it on their own profile screen.'}{office && !own && <> <button className="btn sm" onClick={() => setEditing(true)}>Fill it in for them</button></>}</Note>
      : <div className="stack">{s.change_note && <Note tone="warn"><div className="row"><span className="grow"><strong>{own ? 'You asked HR to change' : 'Change requested'}:</strong> {s.change_note}</span>{office && !own && <><button className="btn primary sm" disabled={busy} onClick={() => void act(() => call('answer_profile_change', { p_employee: employee, p_open: true }), 'They can change their profile once.')}>Let them edit once</button><button className="btn sm" disabled={busy} onClick={() => void act(() => call('answer_profile_change', { p_employee: employee, p_open: false }), 'Request closed.')}>Close request</button></>}</div></Note>}
        {PARTS.map(part => <section key={part.title}><h3>{part.title}</h3><Facts items={part.fields.map(f => [f.label, s[f.name as keyof Saved] as string])} /></section>)}
        <section><h3>Identity documents</h3><div className="docs">{(['aadhaar', 'pan'] as const).map(k => <div key={k} className="doc"><FileCheck2 size={18} /><span className="grow"><strong>{k === 'pan' ? 'PAN' : 'Aadhaar'} card</strong><br /><span className="muted small num">Ends in {s[`${k}_last4`]}</span></span><button className="btn sm" onClick={() => void show(employee, k)}>Open</button></div>)}</div></section>
        <div className="row">{s.locked ? <Badge tone="ok"><Lock size={11} aria-hidden="true" /> Saved and locked</Badge> : <Badge tone="info">Open for one change</Badge>}<span className="muted small grow">Last changed {when(s.updated_at)} by {personName(s.updated_by_name)}</span>{office ? <button className="btn sm" onClick={() => setEditing(true)}>Edit</button> : own && !s.change_note && <button className="btn sm" onClick={() => openForm({ title: 'Ask HR for a change', submit: 'Send to HR', done: 'HR has your request.', fields: [{ name: 'n', label: 'What needs to change', type: 'textarea', required: true }], save: v => call('ask_profile_change', { p_note: v.n }) })}>Ask HR for a change</button>}</div></div>;
  return card ? <Card title="My full profile">{body}</Card> : body;
}
