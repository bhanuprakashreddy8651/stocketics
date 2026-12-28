import { useEffect, useRef, useState, type FormEvent } from 'react';
import { UserRound, X } from 'lucide-react';
import type { Department, Employee, EmployeeStatus } from '../../types';
import { directoryRole, peopleRoleLabels, setEmployeeAccess } from '../../api/peopleAccess';
import { api } from '../../api/pocketbase';
import './EmployeeDetailsDialog.css';

const departments: Department[] = ['Equity Research', 'Advisory Sales', 'IT', 'HR', 'Finance', 'Operations'];
const statuses: EmployeeStatus[] = ['Active', 'On Leave', 'Remote', 'Probation'];

interface Props {
  employee: Employee;
  managerName?: string;
  onClose: () => void;
  onSaved: (message?: string) => void;
}

export function EmployeeDetailsDialog({ employee, managerName, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmingAccess, setConfirmingAccess] = useState(false);
  const role = directoryRole(employee.role);
  const inactive = employee.status === 'Inactive';

  async function changeAccess() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      await setEmployeeAccess(employee.id, inactive);
      onSaved(inactive ? `${employee.name} reactivated. They can sign in again.`
        : `${employee.name} deactivated. They can no longer sign in to the CRM.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not change this employee’s access.');
      setConfirmingAccess(false);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    if (!name) { setError('Enter the employee’s full name.'); return; }
    const next = {
      name, phone: String(data.get('phone') ?? '').trim(), title: String(data.get('title') ?? '').trim(),
      department: data.get('department') as Department, status: data.get('status') as EmployeeStatus,
    };
    const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) =>
      employee[key as keyof typeof next] !== value));
    setError('');
    setSaving(true);
    try {
      if (Object.keys(patch).length) await api.updateEmployee(employee.id, patch);
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the employee details.');
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="employee-details-dialog" aria-labelledby="employee-details-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <form onSubmit={save}>
      <header className="employee-details-header">
        <div className="employee-details-heading"><UserRound size={20} aria-hidden="true" /><div>
          <h2 id="employee-details-title">Employee details</h2><p>{employee.name}</p>
        </div></div>
        <button type="button" className="btn btn-secondary btn-sm" aria-label="Close employee details" onClick={onClose} disabled={saving}><X size={16} /></button>
      </header>
      <div className="employee-details-body">
        {!editing ? <dl className="employee-details-grid">
          {Object.entries({ 'Work email': employee.email, Phone: employee.phone, Department: employee.department,
            Designation: employee.title, Status: employee.status, 'Directory role': role ? peopleRoleLabels[role] : employee.role,
            'Reporting manager': managerName || (employee.managerId ? 'Assigned' : 'Unassigned') }).map(([label, value]) =>
            <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
        </dl> : <fieldset className="employee-details-grid" disabled={saving}>
          <label>Full name<input className="form-input" name="name" required maxLength={120} defaultValue={employee.name} /></label>
          <label>Phone<input className="form-input" name="phone" type="tel" maxLength={40} defaultValue={employee.phone} /></label>
          <label>Department<select className="form-select" name="department" defaultValue={employee.department}>
            {[...new Set([employee.department, ...departments])].map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label>Designation<input className="form-input" name="title" maxLength={120} defaultValue={employee.title} /></label>
          <label>Status<select className="form-select" name="status" defaultValue={employee.status}
            disabled={inactive} title={inactive ? 'Use Reactivate employee to restore access' : undefined}>
            {[...new Set([employee.status, ...statuses])].map(value => <option key={value}>{value}</option>)}
          </select>{inactive && <input type="hidden" name="status" value={employee.status} />}</label>
        </fieldset>}
        {error && <p className="employee-details-error" role="alert">{error}</p>}
        {confirmingAccess && <p className="employee-details-confirm" role="alert">
          {inactive
            ? `Reactivate ${employee.name}? Their status returns to Active and they can sign in again.`
            : `Deactivate ${employee.name}? They lose CRM access and cannot sign in. Their records are kept and you can reactivate them later.`}
        </p>}
      </div>
      <footer className="employee-details-footer">
        {confirmingAccess ? <>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setConfirmingAccess(false)}>Keep as is</button>
          <button type="button" className={`btn ${inactive ? 'btn-primary' : 'btn-danger'}`} disabled={saving} onClick={() => void changeAccess()}>
            {saving ? 'Saving…' : inactive ? 'Reactivate employee' : 'Deactivate employee'}
          </button>
        </> : <button type="button" className={`btn ${inactive ? 'btn-secondary' : 'btn-danger'}`} style={{ marginRight: 'auto' }}
          onClick={() => { setError(''); setConfirmingAccess(true); }}>
          {inactive ? 'Reactivate employee' : 'Deactivate employee'}
        </button>}
        {confirmingAccess ? null : editing ? <>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => { setEditing(false); setError(''); }}>Cancel editing</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
        </> : <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}>Edit details</button>}
      </footer>
    </form>
  </dialog>;
}
