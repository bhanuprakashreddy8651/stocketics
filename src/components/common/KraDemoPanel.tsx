import { useEffect, useState } from 'react';
import { ShieldCheck, Search, CheckCircle2, RotateCcw, FileCheck } from 'lucide-react';
import './KraDemoPanel.css';
import { INITIAL_KYC_DOCUMENTS } from '../../data/workflowInitialData';
const clients = [...new Map(INITIAL_KYC_DOCUMENTS.map(doc => [doc.clientId, doc])).values()];
const stageLabel = (stage?: string) => stage === 'Demo approved' ? 'Approved' : stage === 'Fetched' ? 'Awaiting confirmation' : stage || 'Not checked';
const key = 'stocketics_frontend_kra_demo_v1';
const fixtures = [
 {id:'ready',name:clients[0].clientName,pan:'ABCDE1234F',status:'Validated',city:'Bengaluru',detail:'Identity and address details match the record.'},
 {id:'address',name:clients[1].clientName,pan:'ABCDE1234G',status:'Registered',city:'Pune',detail:'Confirm the address before submitting for review.'},
 {id:'hold',name:clients[2].clientName,pan:'ABCDE1234H',status:'On hold',city:'Chennai',detail:'Clarification is required before this application can proceed.'},
 {id:'missing',name:clients[3].clientName,pan:'ABCDE1234J',status:'Not found',city:'Hyderabad',detail:'No existing record found. Collect the required documents.'},
];
type Stage = 'Fetched'|'Pending manager'|'Changes requested'|'Demo approved';
type Entry = {stage:Stage;history:string[];note?:string};
type Cases = Record<string,Entry>;
function read():Cases { try {const value=JSON.parse(localStorage.getItem(key)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};} catch { return {}; } }
export function KraDemoPanel({role}:{role:'employee'|'manager'}) {
 const [cases,setCases]=useState<Cases>(read),[selected,setSelected]=useState('ready'),[confirmed,setConfirmed]=useState(false),[address,setAddress]=useState(false),[note,setNote]=useState(''),[message,setMessage]=useState('');
 useEffect(()=>{const update=()=>setCases(read());window.addEventListener('storage',update);window.addEventListener('kra-demo-change',update);return()=>{window.removeEventListener('storage',update);window.removeEventListener('kra-demo-change',update);};},[]);
 const f=fixtures.find(item=>item.id===selected)!;const c=cases[selected];const eligible=['ready','address'].includes(selected);
 function update(stage:Stage,label:string){const latest=read();const entry=latest[selected];const next={...latest,[selected]:{stage,note:stage==='Changes requested'?note.trim():entry?.note,history:[...(entry?.history||[]),`${new Date().toLocaleString()} · ${role} · ${label}`]}};try{localStorage.setItem(key,JSON.stringify(next));setCases(next);window.dispatchEvent(new Event('kra-demo-change'));setMessage(label);setConfirmed(false);setAddress(false);setNote('');}catch{setMessage('Unable to save changes. Check browser storage settings.');}}
 const progress=!c?0:c.stage==='Demo approved'?3:c.stage==='Pending manager'?2:1;
 return <section className="kra-demo" aria-label="KRA review">
 <header><div><span className="kra-demo-eyebrow">KYC · {role.toUpperCase()}</span><h2>Review client KYC</h2><p>Select a client, check their details and complete the review.</p></div><ShieldCheck size={32}/></header>
 <div className="kra-demo-banner">Preview environment · Verification is simulated; no real services are activated.</div>
 <div className="kra-demo-layout"><aside><h3>Clients</h3>{fixtures.map(item=><button key={item.id} aria-pressed={selected===item.id} onClick={()=>{setSelected(item.id);setConfirmed(false);setAddress(false);setNote('');setMessage('');}}><strong>{item.name}</strong><span>{cases[item.id] ? stageLabel(cases[item.id].stage) : item.status}</span></button>)}</aside>
 <div className="kra-demo-main"><ol className="kra-demo-progress">{['Select client','Check record','Manager review','Complete'].map((label,i)=><li key={label} className={i<=progress?'active':''} aria-current={i===progress?'step':undefined}><span>{i+1}</span>{label}</li>)}</ol>
 <div className="kra-demo-client"><div><h3>{f.name}</h3><span>{f.pan} · {f.city}</span></div><span className="kra-demo-pill">{stageLabel(c?.stage)}</span></div>
 {!c?<div className="kra-demo-empty"><Search size={28}/><h3>Check the existing KYC record</h3><p>Retrieve the record to see the details and next action.</p><button className="btn btn-primary" onClick={()=>update('Fetched','Record retrieved')}>Check KYC</button></div>:<>
 <div className="kra-demo-facts"><article><small>KRA status</small><strong>{f.status}</strong></article><article><small>Reference</small><strong>KYC-{f.id.toUpperCase()}</strong></article><article><small>Next step</small><strong>{!eligible ? 'Resolve outstanding details' : c.stage === 'Demo approved' ? 'Review complete' : c.stage === 'Pending manager' ? 'Manager review' : 'Confirm details'}</strong></article></div><p>{f.detail}</p>
 {eligible&&<div className="kra-demo-evidence"><FileCheck size={22}/><div><strong>Verification summary</strong><p>Identity: matched. Address: {selected==='address'?'confirmation required':'matched'}.</p></div></div>}
 {role==='employee'&&eligible&&['Fetched','Changes requested'].includes(c.stage)&&<div className="kra-demo-controls">{c.note&&<p>Manager requested: {c.note}</p>}<label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm the client details are correct.</label>{selected==='address'&&<label><input type="checkbox" checked={address} onChange={e=>setAddress(e.target.checked)}/>I confirm the address is correct.</label>}<div style={{display:'flex',gap:'0.5rem',flexWrap:'wrap'}}>{selected==='ready'&&<button className="btn btn-success" disabled={!confirmed} onClick={()=>update('Demo approved','Auto-verified via KRA validation (Duplicate review bypassed)')}><CheckCircle2 size={16}/>Auto-verify via KRA</button>}<button className="btn btn-primary" disabled={!confirmed||(selected==='address'&&!address)} onClick={()=>update('Pending manager','Sent for manager review')}>Send to manager</button></div></div>}
 {role==='manager'&&eligible&&c.stage==='Pending manager'&&<div className="kra-demo-controls"><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I have checked the details and verification summary.</label><details className="kra-correction"><summary>Request a correction</summary><label>Correction note<textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Explain what the employee should check" rows={2}/></label><button className="btn btn-secondary" disabled={!note.trim()} onClick={()=>update('Changes requested','Returned to employee: '+note.trim())}>Send correction request</button></details><div className="kra-demo-buttons"><button className="btn btn-success" disabled={!confirmed} onClick={()=>update('Demo approved','Application approved')}><CheckCircle2 size={16}/>Approve application</button></div></div>}
 {c.stage==='Pending manager'&&role==='employee'&&<p className="kra-demo-feedback">Submitted for manager review. No further action is needed.</p>}
 {role==='manager'&&['Fetched','Changes requested'].includes(c.stage)&&eligible&&<p className="kra-demo-feedback">Waiting for the employee to confirm and submit the details.</p>}
 {c.stage==='Demo approved'&&<p className="kra-demo-feedback"><CheckCircle2 size={18}/> Review complete. The application has been approved.</p>}
 <details><summary>Activity history ({c.history.length})</summary><ol>{c.history.map((event,i)=><li key={i}>{event.replace(/demo case/g, 'application').replace(/demo review/g, 'review').replace(/Demo scenario/g, 'Review').replace(/Mock record/g, 'Record')}</li>)}</ol></details>
 <details><summary>More options</summary><button className="btn btn-secondary kra-demo-restart" onClick={()=>{if(window.confirm('Start this review again? Previous activity will be retained.'))update('Fetched','Review restarted');}}><RotateCcw size={14}/>Start a new review</button></details>
 </>}
 {message&&<p role="status" className="kra-demo-feedback">{message}</p>}
 </div></div></section>;
}
