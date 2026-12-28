import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  changePersonAccess, createPeopleTeam, directoryRole, invitePerson, loadPeopleDirectory, peopleRoles, peopleRoleLabels,
  type PeopleDirectory, type PeopleRole, type PersonAccess,
} from '../../api/peopleAccess';
import './PeopleAccess.css';
import { useApp } from '../../state/store';

const labels: Record<string, string> = peopleRoleLabels;

function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : 'People & Access could not complete the request.';
}

export function PeopleAccess({ staffOnly = false }: { staffOnly?: boolean }) {
  const { setActiveTab, employees } = useApp();
  const [directory, setDirectory] = useState<PeopleDirectory | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<PeopleRole>('employee');
  const [employeeId, setEmployeeId] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newTeam, setNewTeam] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamManager, setTeamManager] = useState('');
  const [confirmAction, setConfirmAction] = useState<'role' | 'team' | 'deactivate' | null>(null);
  const selected = directory?.people.find(person => person.id === selectedId);
  const roles = peopleRoles.filter(role => staffOnly
    ? role === 'employee' || role === 'team_lead' || role === 'manager' || (role === 'hr' && directory?.seniorHr)
    : role !== 'super_admin' || directory?.superAdmin);
  const requiresRecord = staffOnly || inviteRole === 'employee' || inviteRole === 'team_lead' || inviteRole === 'manager';
  const inviteRecord = directory?.employees.find(employee => employee.id === employeeId);
  const employeeNameCounts = new Map<string, number>();
  for (const employee of directory?.employees ?? []) {
    const name = employee.name.trim().toLowerCase();
    employeeNameCounts.set(name, (employeeNameCounts.get(name) ?? 0) + 1);
  }
  const savedRole = directoryRole(inviteRecord?.role ?? employees.find(employee => employee.id === employeeId)?.role);
  const canEdit = directory && selected && selected.id !== directory.actorId
    && (directory.superAdmin || !selected.roles.includes('super_admin'));

  const refresh = useCallback(async () => {
    setDirectory(await loadPeopleDirectory(staffOnly));
  }, [staffOnly]);

  useEffect(() => {
    let active = true;
    void loadPeopleDirectory(staffOnly).then(data => {
      if (active) setDirectory(data);
    }).catch(reason => {
      if (active) setError(errorMessage(reason));
    });
    return () => { active = false; };
  }, [staffOnly]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const message = await work();
      setNotice(message);
      try {
        await refresh();
      } catch {
        setDirectory(null);
        setError('The change was saved, but the directory could not refresh. Reload it before making another change.');
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  function select(person: PersonAccess) {
    setSelectedId(person.id);
    setNewRole(person.roles.length === 1 ? person.roles[0] : '');
    setNewTeam(person.teamIds.length === 1 ? person.teamIds[0] : '');
    setConfirmAction(null);
    setError('');
    setNotice('');
  }

  function sendInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (inviteRecord && (!savedRole || !roles.includes(savedRole))) {
      setError(savedRole ? 'Your account cannot invite this employee role.' : 'Set the employee’s role in Employee Directory before inviting them.');
      return;
    }
    if (requiresRecord && !directory?.employees.some(employee => employee.id === employeeId)) {
      setNotice('');
      setError(directory?.employees.length
        ? 'Select the employee record for this invitation.'
        : 'Create the staff record in Employee Directory, then return here to invite them.');
      return;
    }
    const employee = employees.find(record => record.id === employeeId);
    if (inviteRole !== 'hr' && employee?.email && employee.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      setNotice('');
      setError('Use the work email saved on the selected employee record.');
      return;
    }
    void run(async () => {
      const result = await invitePerson(email, savedRole ?? inviteRole, employeeId);
      setEmail('');
      setEmployeeId('');
      return result.invited ? 'Invitation requested and CRM role assigned.' : 'Existing Auth account linked. The user can sign in or request a password reset.';
    });
  }

  function applyChange() {
    if (!selected || !confirmAction) return;
    const action = confirmAction;
    void run(async () => {
      await changePersonAccess(selected, action, action === 'role' && newRole ? newRole as PeopleRole : null,
        action === 'team' && newTeam ? newTeam : null);
      setConfirmAction(null);
      if (action === 'deactivate') return 'CRM access deactivated.';
      if (action === 'team') return 'Team and reporting line updated.';
      return newRole ? 'Previous roles replaced.' : 'All CRM roles removed.';
    });
  }

  const query = search.trim().toLowerCase();
  const people = directory?.people.filter(person =>
    [person.name, person.email, ...person.roles.map(role => labels[role] || role)]
      .some(text => text?.toLowerCase().includes(query))) || [];

  return <section className="people-access" aria-labelledby="people-access-title">
    <header><h1 id="people-access-title">{staffOnly ? 'Staff Invitations' : 'People & Access'}</h1>
      <p>{staffOnly ? 'Invite employees, team leaders, and managers.' : 'Invite staff and manage CRM access and team assignments.'}</p>
      <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(staffOnly ? 'employees' : 'admin-employees')}>Open Employee Directory</button></header>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!directory ? error
      ? <button className="btn btn-secondary" disabled={busy} onClick={() => void run(async () => {
        await refresh(); return 'Directory refreshed.';
      })}>Reload directory</button>
      : <p role="status">Loading accounts…</p> : <>
      <form className="people-panel people-form" onSubmit={sendInvitation} noValidate={requiresRecord && !directory.employees.length}>
        <h2>Invite a user</h2>
        {!staffOnly && !inviteRecord && <label>CRM role<select value={inviteRole} onChange={event => setInviteRole(event.target.value as PeopleRole)}>
          {roles.map(role => <option key={role} value={role}>{labels[role]}</option>)}
        </select></label>}
        {(staffOnly || inviteRole !== 'hr') && <label>Employee record<select value={employeeId} required={requiresRecord}
          onChange={event => {
            const id = event.target.value;
            setEmployeeId(id);
            const employee = directory.employees.find(record => record.id === id);
            setEmail(employee?.email ?? employees.find(record => record.id === id)?.email ?? '');
          }}>
          <option value="">Select an employee</option>
          {directory.employees.map(employee => {
            const name = employee.name.trim();
            const workEmail = employee.email || employees.find(record => record.id === employee.id)?.email;
            const showEmail = !name || (employeeNameCounts.get(name.toLowerCase()) ?? 0) > 1;
            const label = showEmail && name && workEmail ? `${name} · ${workEmail}` : name || workEmail || 'Unnamed employee';
            return <option key={employee.id} value={employee.id}>{label}</option>;
          })}
        </select></label>}
        <label>Work email<input type="email" required readOnly={staffOnly} value={email} onChange={event => setEmail(event.target.value)} /></label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Working…' : 'Invite or link account'}</button>
        {requiresRecord && !directory.employees.length && <div className="people-form-note">
          <p>No staff records are available to invite. Create one in Employee Directory first.</p>
          <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(staffOnly ? 'employees' : 'admin-employees')}>Create employee record</button>
        </div>}
      </form>
      {!staffOnly && <>
      <details className="people-panel">
        <summary>Create a team</summary>
        <form className="people-form" onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            await createPeopleTeam(teamName, teamManager);
            setTeamName('');
            setTeamManager('');
            return 'Team created.';
          });
        }}>
          <label>Team name<input required maxLength={80} value={teamName} onChange={event => setTeamName(event.target.value)} /></label>
          <label>Team manager<select value={teamManager} onChange={event => setTeamManager(event.target.value)}>
            <option value="">No manager</option>
            {directory.people.filter(person => !person.disabled && person.employeeId
              && person.roles.some(role => role === 'manager' || role === 'team_lead'))
              .map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          <button className="btn btn-primary" disabled={busy}>Create team</button>
        </form>
      </details>
      <div className="people-layout">
        <div className="people-panel">
          <h2>Accounts</h2>
          <label>Search accounts<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <ul className="people-list">
            {people.map(person => <li key={person.id}>
              <button type="button" aria-pressed={person.id === selectedId} disabled={busy} onClick={() => select(person)}>
                <strong>{person.name}</strong>
                <span>{person.email} · {person.disabled ? 'Deactivated' : person.roles.map(role => labels[role] || role).join(', ') || 'No role'}</span>
              </button>
            </li>)}
          </ul>
          {people.length === 0 && <p>No matching accounts.</p>}
        </div>
        <div className="people-panel">
          <h2>{selected?.name || 'Account details'}</h2>
          {!selected ? <p>Select an account to manage its access.</p> : <>
            <p>{selected.email}</p>
            <p>Current roles: {selected.roles.map(role => labels[role] || role).join(', ') || 'None'}</p>
            <p>Team membership: {selected.teamIds.map(id => directory.teams.find(team => team.id === id)?.name || id).join(', ') || 'None'}</p>
            {selected.managedTeamIds.length > 0 && <p>Manages: {selected.managedTeamIds.map(id => directory.teams.find(team => team.id === id)?.name || id).join(', ')}</p>}
            {!canEdit && <p>This account cannot be edited from your session.</p>}
            {selected.disabled && <p>CRM access deactivated.</p>}
            {canEdit && !selected.disabled && <fieldset disabled={busy} className="people-actions">
              <label>Replacement role<select value={newRole} onChange={event => { setNewRole(event.target.value); setConfirmAction(null); }}>
                <option value="">Remove all roles</option>
                {roles.map(role => <option key={role} value={role}>{labels[role]}</option>)}
              </select></label>
              <button className="btn btn-secondary" onClick={() => setConfirmAction('role')}>Review role change</button>
              <label>Destination team<select value={newTeam} onChange={event => { setNewTeam(event.target.value); setConfirmAction(null); }}
                disabled={!selected.employeeId}>
                <option value="">No team</option>
                {directory.teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select></label>
              <button className="btn btn-secondary" disabled={!selected.employeeId} onClick={() => setConfirmAction('team')}>Review team move</button>
              <button className="btn btn-secondary" onClick={() => setConfirmAction('deactivate')}>Deactivate access</button>
              {confirmAction && <div className="people-confirm">
                <p>{confirmAction === 'role' ? (newRole ? 'Replace all existing roles with ' + labels[newRole] + '?' : 'Remove all roles and block CRM access?')
                  : confirmAction === 'team' ? 'Replace existing team memberships and update the employee’s reporting line?'
                    : 'Block this account from accessing CRM records?'}</p>
                <button className="btn btn-primary" onClick={applyChange}>{busy ? 'Saving…' : 'Confirm change'}</button>{' '}
                <button className="btn btn-secondary" onClick={() => setConfirmAction(null)}>Cancel</button>
              </div>}
            </fieldset>}
          </>}
        </div>
      </div>
      </>}
    </>}
  </section>;
}
