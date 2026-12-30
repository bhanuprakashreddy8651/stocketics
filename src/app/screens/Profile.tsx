import { Cake, KeyRound, Moon, Sun } from 'lucide-react';
import { requestPasswordReset } from '../../api/supabase';
import { PASSWORD_SETUP_PATH } from '../../api/passwordSetup';
import { check, day, db, initials, ROLE_NAMES, useData, useMe } from '../core';
import { openForm } from '../forms';
import { setTheme, useTheme } from '../theme';
import { Card, Facts, Failed, Note, Page, Skeleton } from '../ui';
import { birthdayText, editBirthday } from './birthdays';

interface Own { id: string; name: string; phone: string | null; department: string | null; title: string | null; joinDate: string | null; dob: string | null }
export function Profile() {
  const me = useMe(); const theme = useTheme();
  const own = useData(async () => { if (!me.employeeId) return null; const { data, error } = await db().from('employees').select('id,name,phone,department,title,joinDate,dob').eq('id', me.employeeId).maybeSingle(); check(error); return data as Own | null; }, [me.employeeId], 'profile');
  // Demo logins use addresses that cannot receive email.
  const canReset = !/\.invalid$/.test(me.email);
  const reset = () => openForm({ title: 'Change your password', lead: `A link to choose a new password goes to ${me.email}.`, submit: 'Send the link', done: 'Link sent. Check your email.', fields: [], save: () => requestPasswordReset(me.email, `${window.location.origin}${import.meta.env.DEV ? '/login' : PASSWORD_SETUP_PATH}`) });
  return <Page title="My profile" lead="Your details as your colleagues and HR see them."><div className="grid2"><Card title="About you"><div className="stack"><div className="person"><span className="avatar is-big">{initials(me.name)}</span><span><strong style={{ fontSize: 18 }}>{me.name}</strong><br /><span className="muted">{ROLE_NAMES[me.role]}</span></span></div>
    {own.error ? <Failed error={own.error} retry={own.reload} /> : own.loading ? <Skeleton /> : <><Facts items={[['Email', me.email], ...(own.data ? [['Mobile', own.data.phone], ['Department', own.data.department], ['Designation', own.data.title], ['Joined', day(own.data.joinDate)], ['Birthday', birthdayText(own.data.dob)]] as [string, string | null][] : [])]} />
      {own.data ? <div><button className="btn" onClick={() => editBirthday(own.data!, true)}><Cake size={16} />{own.data.dob ? 'Change birthday' : 'Add your birthday'}</button></div> : <Note>Your login is not linked to an employee record. HR can link it if you need leave or birthday wishes.</Note>}</>}</div></Card>
    <Card title="Your settings"><div className="docs"><div className="doc"><span className="grow"><strong>Appearance</strong><br /><span className="muted small">{theme === 'light' ? 'Light' : 'Dark'} colours on this device</span></span><button className="btn sm" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}Use {theme === 'light' ? 'dark' : 'light'}</button></div>
      <div className="doc"><span className="grow"><strong>Password</strong><br /><span className="muted small">{canReset ? 'Changed through a link sent to your email' : 'This demo login is shared, so its password stays the same'}</span></span>{canReset && <button className="btn sm" onClick={reset}><KeyRound size={14} />Change</button>}</div></div></Card></div></Page>;
}
