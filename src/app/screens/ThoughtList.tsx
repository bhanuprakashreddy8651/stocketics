import { useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { addDays, call, count, day, errorText, isoDay, toast, useAction } from '../core';
import { Dialog, Note } from '../ui';

const MOST = 90;
/** One thought on each line. "Thought | Who said it" also saves the name. */
const read = (text: string) => text.split(/\r?\n/).map(l => l.replace(/^\s*(\d+[.)]|[-\u2022])\s+/, '').trim()).filter(Boolean).map(l => { const [body, ...who] = l.split(/\t|\s*\|\s*/); return { body: body.trim().replace(/^["\u201C](.*)["\u201D]$/, '$1'), author: who.join(' ').trim().slice(0, 80) }; });
async function open(file: File) {
  if (file.size > 2 * 1024 * 1024) throw new Error('The file is larger than 2 MB.'); if (/\.(txt|csv)$/i.test(file.name) && !/\.csv$/i.test(file.name)) return file.text();
  const XLSX = await import('xlsx'); const book = XLSX.read(await file.arrayBuffer()); const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1, defval: '' });
  return rows.map(r => r.slice(0, 2).map(c => String(c).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ')).filter(l => l && !/^(thoughts?|quotes?)(\s*\||$)/i.test(l)).join('\n');
}
export function ThoughtList({ taken, onClose }: { taken: Set<string>; onClose: () => void }) {
  const [text, setText] = useState(''); const input = useRef<HTMLInputElement>(null); const { act, busy } = useAction(); const lines = read(text); const free: string[] = []; for (let d = isoDay(); free.length < Math.min(lines.length, MOST); d = addDays(d, 1)) if (!taken.has(d)) free.push(d);
  const plan = lines.slice(0, MOST).map((l, i) => ({ ...l, day: free[i], wrong: l.body.length < 5 ? 'Too short' : l.body.length > 280 ? `${l.body.length - 280} characters too long` : '' })); const wrong = plan.filter(p => p.wrong).length;
  return <Dialog title="Add many thoughts" lead={`One on each line, up to ${MOST}. Each goes on the next free day.`} onClose={() => !busy && onClose()} wide><div className="dlg-body"><textarea className="input" style={{ minHeight: 150 }} aria-label="Thoughts, one on each line" placeholder={'Small steps every day lead to big results.\nDiscipline beats motivation. | Name of the speaker'} value={text} onChange={e => setText(e.target.value)} />
    <div className="row"><input ref={input} hidden type="file" accept=".txt,.csv,.xlsx,.xls" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) open(f).then(setText, r => toast(errorText(r), { bad: true })); }} /><button className="btn" onClick={() => input.current?.click()}><FileUp size={16} />Use a file</button><span className="muted small">Text, CSV or Excel. A second column holds who said it.</span></div>
    {lines.length > MOST && <Note tone="warn">Only the first {MOST} are used. {count(lines.length - MOST)} are left out.</Note>}{wrong > 0 && <Note tone="bad">{wrong} {wrong === 1 ? 'line needs' : 'lines need'} fixing before you can save.</Note>}
    {plan.length > 0 && <ol className="thought-plan">{plan.map(p => <li key={p.day} className={p.wrong ? 'is-bad' : ''}><strong>{day(p.day)}</strong><span>{p.body}{p.author && <small> {p.author}</small>}{p.wrong && <em> {p.wrong}</em>}</span></li>)}</ol>}</div>
    <div className="dlg-foot"><button className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !plan.length || wrong > 0} onClick={() => void act(() => call('save_thoughts', { p_items: plan.map(p => ({ day: p.day, body: p.body, author: p.author })) }), n => `${count(n)} thoughts saved.`).then(ok => { if (ok) onClose(); })}>{busy && <Loader2 size={15} className="spin" />}Save {plan.length ? count(plan.length) : ''} thoughts</button></div></Dialog>;
}
