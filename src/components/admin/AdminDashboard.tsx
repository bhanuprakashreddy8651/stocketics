import { useEffect, useState, type FormEvent } from 'react';
import { Activity, ArrowRight, CheckCircle2, Database, Menu, Moon, RefreshCw, ShieldCheck, Sun, Users, Wrench } from 'lucide-react';
import { useApp } from '../../state/store';
import { loadPeopleDirectory, type PeopleDirectory } from '../../api/peopleAccess';
import { loadAdminActivity, repairLeadAssignment, type AdminAuditEvent } from '../../api/adminOperations';
import { EmployeeDirectory } from '../hr/EmployeeDirectory';
import './AdminDashboard.css';

const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
});

const leadFilters = [
  ['all', 'All leads'],
  ['unassigned', 'Unassigned'],
  ['flagged', 'Flagged for review'],
] as const;
type LeadFilter = typeof leadFilters[number][0];

function describe(error: unknown) {
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export function AdminHeader() {
  const { currentUser, theme, toggleTheme, toggleMobileMenu } = useApp();
  return <header className="admin-topbar">
    <div><button className="btn btn-secondary admin-topbar-menu" type="button" onClick={toggleMobileMenu} aria-label="Toggle navigation"><Menu size={18} /></button>
      <ShieldCheck size={19} aria-hidden="true" /><span className="admin-account-name">{currentUser.name}</span>
    </div>
    <button className="btn btn-secondary" type="button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  </header>;
}

export function AdminDashboard() {
  const {
    employees, advisoryLeads, databaseStatus, databaseIssues, databaseCheckedAt,
    retryDatabase, activeTab, setActiveTab, showToast,
  } = useApp();
  const [directory, setDirectory] = useState<PeopleDirectory | null>(null);
  const [activity, setActivity] = useState<AdminAuditEvent[] | null>(null);
  const [accessError, setAccessError] = useState('');
  const [auditError, setAuditError] = useState('');
  const [filter, setFilter] = useState<LeadFilter>('unassigned');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<{ id: string; owner: string } | null>(null);
  const [recipient, setRecipient] = useState('');
  const [reason, setReason] = useState('');
  const [repairError, setRepairError] = useState('');
  const [saving, setSaving] = useState(false);
  const operations = activeTab === 'admin-operations';
  const dbReady = databaseStatus === 'connected' || databaseStatus === 'partial';

  useEffect(() => {
    let live = true;
    if (!dbReady) return;
    void loadPeopleDirectory().then(result => {
      if (live) { setDirectory(result); setAccessError(''); }
    }).catch(error => {
      if (live) { setDirectory(null); setAccessError(describe(error)); }
    });
    void loadAdminActivity().then(result => {
      if (live) { setActivity(result); setAuditError(''); }
    }).catch(error => {
      if (live) { setActivity(null); setAuditError(describe(error)); }
    });
    return () => { live = false; };
  }, [dbReady, databaseCheckedAt]);

  if (activeTab === 'admin-employees') return <EmployeeDirectory />;

  const unassigned = advisoryLeads.filter(lead => !lead.assignedToId && !lead.isTeamPool);
  const flagged = advisoryLeads.filter(lead => /\b(duplicate|invalid)\b/i.test(lead.response || ''));
  const availableIds = new Set(directory?.people.filter(person =>
    !person.disabled && person.roles.some(role => ['employee', 'team_lead', 'manager'].includes(role)))
    .map(person => person.employeeId));
  const recipients = employees.filter(employee => availableIds.has(employee.id)
    && ['Active', 'Remote'].includes(employee.status));
  const activeCount = directory?.people.filter(person => !person.disabled && person.roles.length > 0).length;
  const base = filter === 'unassigned' ? unassigned : filter === 'flagged' ? flagged : advisoryLeads;
  const query = search.trim().toLowerCase();
  const matches = base.filter(lead => [lead.clientName, lead.leadCode, lead.assignedToName]
    .some(value => value?.toLowerCase().includes(query)));
  const leadToRepair = selected && advisoryLeads.find(lead => selected.id === lead.id);
  const dataAvailable = (module: string) => dbReady
    && !databaseIssues.some(issue => issue.startsWith(module + ':'));
  const leadsAvailable = dataAvailable('Leads');
  const peopleAvailable = dataAvailable('Employees');

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !recipient || !reason || saving) return;
    setSaving(true);
    setRepairError('');
    try {
      await repairLeadAssignment(selected.id, selected.owner, recipient, reason);
      setSelected(null);
      showToast('Lead assignment saved and recorded in the audit log.', 'success');
      retryDatabase();
    } catch (error) {
      setRepairError(describe(error));
    } finally {
      setSaving(false);
    }
  }

  function openOperations(nextFilter: LeadFilter) {
    setFilter(nextFilter);
    setSearch('');
    setSelected(null);
    setActiveTab('admin-operations');
  }

  const status = databaseStatus === 'connected' ? 'Connected' : databaseStatus === 'partial' ? 'Needs attention'
    : databaseStatus === 'offline' ? 'Offline' : 'Checking…';

  return <section className="admin-dashboard" aria-labelledby="admin-dashboard-title">
    <div className="admin-hero">
      <div>
        <div className="admin-hero-label"><ShieldCheck size={17} /> Administrator workspace</div>
        <h1 id="admin-dashboard-title">{operations ? 'Operations & Recovery' : 'System Administration'}</h1>
        <p>{operations ? 'Review lead assignments and correct ownership when a workflow is blocked.'
          : 'Manage people, check database health, and review operational issues.'}</p>
      </div>
      <div className="admin-actions">
        <button type="button" className="btn btn-secondary" onClick={retryDatabase} disabled={databaseStatus === 'checking'}>
          <RefreshCw size={16} /> Refresh records
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setActiveTab(operations ? 'dashboard' : 'people-access')}>
          {operations ? 'Overview' : 'People & Access'} <ArrowRight size={16} />
        </button>
      </div>
    </div>

    <div className="admin-metrics">
      <div className="admin-metric"><Database /><span>Database</span><strong>{status}</strong>
        <small>{databaseCheckedAt ? dateTime.format(new Date(databaseCheckedAt)) + ' IST' : 'Awaiting connection check'}</small></div>
      <button type="button" className="admin-metric" onClick={() => setActiveTab('people-access')}>
        <Users /><span>Active CRM accounts</span><strong>{dbReady ? activeCount ?? '—' : '—'}</strong><small>Manage roles and teams</small></button>
      <button type="button" className="admin-metric" onClick={() => openOperations('unassigned')}>
        <Wrench /><span>Unassigned leads</span><strong>{leadsAvailable ? unassigned.length : '—'}</strong><small>Review assignments</small></button>
      <button type="button" className="admin-metric" onClick={() => setActiveTab('admin-employees')}>
        <Activity /><span>Employee records</span><strong>{peopleAvailable ? employees.length : '—'}</strong><small>Open employee directory</small></button>
    </div>

    {(databaseIssues.length > 0 || accessError || auditError) && <aside className="admin-panel admin-warning" aria-label="System issues">
      <h2>Issues to review</h2>
      <ul>{databaseIssues.map(issue => <li key={issue}>{issue}</li>)}
        {accessError && <li>People &amp; Access: {accessError}</li>}
        {auditError && <li>Audit log: {auditError}</li>}</ul>
    </aside>}

    {operations ? <div className="admin-panel">
      <h2>Lead assignments</h2>
      <div className="admin-filters">
        <label>Lead view<select value={filter} onChange={event => { setFilter(event.target.value as LeadFilter); setSelected(null); }}>
          {leadFilters.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
        <label>Find a lead<input type="search" value={search} placeholder="Name, lead code, or owner"
          onChange={event => setSearch(event.target.value)} /></label>
      </div>
      {leadToRepair && leadsAvailable && <form className="admin-repair" onSubmit={saveAssignment}>
        <div><h3>Change owner for {leadToRepair.clientName || leadToRepair.id}</h3>
          <p>Current owner: {leadToRepair.assignedToName || 'Unassigned'}</p></div>
        <div className="admin-filters">
          <label>New owner<select required value={recipient} disabled={saving} onChange={event => setRecipient(event.target.value)}>
            <option value="">Select an available employee</option>
            {recipients.filter(person => person.id !== leadToRepair.assignedToId).map(person =>
              <option value={person.id} key={person.id}>{person.name}</option>)}
          </select></label>
          <label>Reason<select required value={reason} disabled={saving} onChange={event => setReason(event.target.value)}>
            <option value="">Select a reason</option><option value="unassigned">Lead was unassigned</option>
            <option value="incorrect_owner">Incorrect owner</option><option value="staff_unavailable">Staff unavailable</option>
          </select></label>
        </div>
        {repairError && <p role="alert">{repairError}</p>}
        <div className="admin-actions">
          <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Confirm assignment'}</button>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setSelected(null)}>Cancel</button>
        </div>
      </form>}
      {!leadsAvailable ? <p role="status">Lead records are unavailable. Refresh the database connection to continue.</p>
        : matches.length === 0 ? <p role="status">No leads match this view.</p>
        : <div className="admin-table-wrap"><table>
          <thead><tr><th scope="col">Lead</th><th scope="col">Status</th><th scope="col">Owner</th><th scope="col">Action</th></tr></thead>
          <tbody>{matches.slice(0, 50).map(lead => <tr key={lead.id}>
            <th scope="row">{lead.clientName || lead.id}<small>{lead.leadCode}</small></th>
            <td>{lead.status}</td><td>{lead.assignedToName || (lead.isTeamPool ? 'Team pool' : 'Unassigned')}</td>
            <td>{['Converted','Lost'].includes(lead.status) ? 'Closed'
              : <button type="button" className="btn btn-secondary" disabled={saving || !peopleAvailable || !recipients.length}
              onClick={() => {
                setSelected({ id: lead.id, owner: lead.assignedToId });
                setRecipient(''); setReason(''); setRepairError('');
              }}>Change owner</button>}</td>
          </tr>)}</tbody>
        </table></div>}
      {matches.length > 50 && <p>Showing the first 50 matching leads. Use search to narrow the results.</p>}
      {leadsAvailable && !recipients.length && <p>Link an available employee with sales access in People &amp; Access before reassigning a lead.</p>}
    </div> : <div className="admin-columns">
      <section className="admin-panel">
        <h2>Operations</h2>
        <div className="admin-link-list">
          <button type="button" onClick={() => openOperations('all')}><Wrench size={18} />
            <span><strong>Lead assignments</strong><small>Review records and correct ownership</small></span><ArrowRight size={17} /></button>
          <button type="button" onClick={() => openOperations('flagged')}><CheckCircle2 size={18} />
            <span><strong>Flagged leads</strong><small>{leadsAvailable ? flagged.length + ' leads marked duplicate or invalid' : 'Lead data unavailable'}</small></span><ArrowRight size={17} /></button>
          <button type="button" onClick={() => setActiveTab('admin-employees')}><Users size={18} />
            <span><strong>Employee onboarding</strong><small>Create an employee record before inviting them</small></span><ArrowRight size={17} /></button>
        </div>
        <p className="admin-muted">Finance, KYC decisions, and messaging require their own configured workflows.</p>
      </section>
      <section className="admin-panel">
        <h2>Recent audited changes</h2>
        {auditError || databaseStatus === 'offline' ? <p>Audit history could not be loaded.</p> : !activity || !dbReady ? <p role="status">Loading audit history…</p>
          : !activity.length ? <p>No audited changes recorded yet.</p>
          : <ul className="admin-audit">{activity.map(event => <li key={event.id}>
            <strong>{event.action.replace(/[._]/g, ' ')}</strong>
            <span>{event.entity_type.replaceAll('_', ' ')} · {dateTime.format(new Date(event.created_at))}</span>
          </li>)}</ul>}
      </section>
    </div>}
  </section>;
}
