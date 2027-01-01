import { useState, type KeyboardEvent } from 'react';
import { Search } from 'lucide-react';
import { go, useMe } from './core';
import { allowed, SCREENS } from './nav';
import { Dialog } from './ui';

/** Tells the popup which field takes the cursor when it opens. */
const startHere = (field: HTMLInputElement | null) => field?.setAttribute('autofocus', '');

/** Opens any screen by typing part of its name. */
export function FindScreen({ onClose }: { onClose: () => void }) {
  const me = useMe(); const [text, setText] = useState(''); const [at, setAt] = useState(0); const found = allowed(me.role).filter(id => SCREENS[id].label.toLowerCase().includes(text.trim().toLowerCase()));
  const open = (id?: (typeof found)[number]) => { if (id) { go(id); onClose(); } };
  const keys = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); open(found[at]); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (found.length) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length); } };
  return <Dialog title="Go to a screen" onClose={onClose}><div className="finder"><div className="find"><Search size={16} aria-hidden="true" /><input className="input" ref={startHere} aria-label="Screen name" placeholder="Type a screen name" value={text} onChange={e => { setText(e.target.value); setAt(0); }} onKeyDown={keys} /></div>
    {found.length ? <ul>{found.map((id, i) => { const { label, icon: Icon } = SCREENS[id]; return <li key={id}><button ref={i === at ? node => node?.scrollIntoView({ block: 'nearest' }) : undefined} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => open(id)}><Icon size={17} aria-hidden="true" />{label}</button></li>; })}</ul> : <p className="muted">No screen has that name.</p>}</div></Dialog>;
}
