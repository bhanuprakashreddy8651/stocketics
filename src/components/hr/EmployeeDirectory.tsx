import React, { useState } from 'react';
import { useApp } from '../../state/store';
import { Employee, Department, EmployeeStatus } from '../../types';
import { Search, Plus, X, UserCheck, Shield } from 'lucide-react';
import { directoryRole, peopleRoleLabels } from '../../api/peopleAccess';
import { api } from '../../api/pocketbase';
import { EmployeeDetailsDialog } from './EmployeeDetailsDialog';

const directoryRoles = [
  ['employee', 'Employee'], ['team_leader', 'Team leader'], ['manager', 'Manager'], ['hr', 'HR'],
] as const;

export const EmployeeDirectory: React.FC = () => {
  const { employees, addEmployee, retryDatabase, showToast } = useApp();
  const [details, setDetails] = useState<Employee | null>(null);
  const [roleSaveError, setRoleSaveError] = useState('');
  const [savingRoleFor, setSavingRoleFor] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState<string>('All');
  const [selectedStatus, setSelectedStatus] = useState<string>('All');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // New Employee Form State
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    role: '',
    department: 'Equity Research' as Department,
    title: '',
    salary: 0, // set later in HR Payroll
    status: 'Active' as EmployeeStatus,
    avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
    joinDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    leaveBalance: { paid: 14, sick: 6, comp: 2 },
  });

  const filteredEmployees = employees.filter(emp => {
    const matchesSearch = 
      emp.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.title.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesDept = selectedDept === 'All' || emp.department === selectedDept;
    const matchesStatus = selectedStatus === 'All' || emp.status === selectedStatus;
    return matchesSearch && matchesDept && matchesStatus;
  });

  const handleSubmitNewEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !formData.name.trim() || !formData.email.trim() || !directoryRole(formData.role)) return;
    setSaving(true);
    setSaveError('');
    try {
      await addEmployee({ ...formData, name: formData.name.trim(), email: formData.email.trim().toLowerCase() });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'The employee record could not be saved.');
      return;
    } finally {
      setSaving(false);
    }
    setIsDrawerOpen(false);
    setFormData({
      name: '',
      email: '',
      phone: '',
      role: '',
      department: 'Equity Research',
      title: '',
      salary: 0, // set later in HR Payroll
      status: 'Active',
      avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      joinDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      leaveBalance: { paid: 14, sick: 6, comp: 2 },
    });
  };

  async function saveMissingRole(employeeId: string, role: string) {
    if (!directoryRoles.some(([value]) => value === role) || savingRoleFor) return;
    setSavingRoleFor(employeeId);
    setRoleSaveError('');
    try {
      await api.updateEmployee(employeeId, { role });
      retryDatabase();
    } catch (error) {
      setRoleSaveError(error instanceof Error ? error.message : 'The employee role could not be saved.');
    } finally {
      setSavingRoleFor(null);
    }
  }

  const getDeptClass = (dept: Department) => {
    switch (dept) {
      case 'HR': return 'dept-hr';
      case 'IT': return 'dept-it';
      case 'Equity Research': return 'dept-research';
      case 'Advisory Sales': return 'dept-sales';
      case 'Finance': return 'dept-finance';
      case 'Operations': return 'dept-ops';
      default: return 'dept-research';
    }
  };



  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>Employee Directory</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Workforce roster, profile management & asset verification for Stocketics Research.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem' }}>

          <button className="btn btn-primary" onClick={() => { setSaveError(''); setIsDrawerOpen(true); }}>
            <Plus size={16} />
            <span>Onboard New Employee</span>
          </button>
        </div>
      </div>

      {/* Table Container with Filters */}
      <div className="table-container">
        {roleSaveError && <p role="alert">{roleSaveError}</p>}
        <div className="table-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div className="table-search-input">
              <Search size={15} style={{ color: 'var(--text-muted)' }} />
              <input 
                type="text" 
                placeholder="Filter by name, email or designation..." 
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>

            <select 
              className="form-select" 
              style={{ fontSize: '0.84rem', padding: '0.45rem 0.85rem' }}
              value={selectedDept}
              onChange={e => setSelectedDept(e.target.value)}
            >
              <option value="All">All Departments</option>
              <option value="HR">HR</option>
              <option value="IT">IT & Architecture</option>
              <option value="Equity Research">Equity Research</option>
              <option value="Advisory Sales">Advisory Sales</option>
              <option value="Finance">Finance</option>
              <option value="Operations">Operations</option>
            </select>

            <select 
              className="form-select" 
              style={{ fontSize: '0.84rem', padding: '0.45rem 0.85rem' }}
              value={selectedStatus}
              onChange={e => setSelectedStatus(e.target.value)}
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="On Leave">On Leave</option>
              <option value="Remote">Remote</option>
              <option value="Probation">Probation</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            Showing {filteredEmployees.length} of {employees.length} personnel
          </div>
        </div>

        <div className="table-wrapper responsive-table-wrap" style={{ overflowX: 'auto' }}>
          <table className="data-table table-min-850">
            <thead>
              <tr>
                <th>Personnel</th>
                <th>Department</th>
                <th>Designation</th>
                <th>Work Status</th>
                <th>Join Date</th>
                <th>Leave Quota (P/S/C)</th>
                <th>Monthly Gross</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEmployees.map(emp => (
                <tr key={emp.id}>
                  <td>
                    <div className="user-cell">
                      <img src={emp.avatar} alt={emp.name} />
                      <div>
                        <div className="user-cell-name">{emp.name}</div>
                        <div className="user-cell-sub">{emp.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className={`dept-pill ${getDeptClass(emp.department)}`}>
                      {emp.department}
                    </span>
                  </td>
                  <td style={{ fontWeight: 500 }}>{emp.title}
                    {directoryRole(emp.role) ? <div>{peopleRoleLabels[directoryRole(emp.role)!]}</div> :
                      <select className="form-select" aria-label={`Set role for ${emp.name}`} value="" disabled={savingRoleFor !== null}
                        onChange={event => void saveMissingRole(emp.id, event.target.value)}>
                        <option value="">{savingRoleFor === emp.id ? 'Saving…' : 'Set missing role'}</option>
                        {directoryRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>}
                  </td>
                  <td>
                    <span className={`badge ${emp.status === 'Active' ? 'badge-active' : emp.status === 'On Leave' ? 'badge-leave' : emp.status === 'Inactive' ? 'badge-inactive' : 'badge-remote'}`}>
                      <span className="badge-dot" />
                      {emp.status}
                    </span>
                  </td>
                  <td style={{ fontSize: '0.82rem' }}>{emp.joinDate}</td>
                  <td>
                    <span className="mono-cell" style={{ fontSize: '0.82rem' }}>
                      {emp.leaveBalance.paid}P / {emp.leaveBalance.sick}S / {emp.leaveBalance.comp}C
                    </span>
                  </td>
                  <td className="mono-cell">{emp.salary ? `₹${emp.salary.toLocaleString('en-IN')}` : 'Set in Payroll'}</td>
                  <td>
                    <button 
                      className="btn btn-secondary btn-sm"
                      onClick={() => setDetails(emp)}
                    >
                      View details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {details && <EmployeeDetailsDialog employee={details}
        managerName={employees.find(employee => employee.id === details.managerId)?.name}
        onClose={() => setDetails(null)} onSaved={(message = 'Employee details saved.') => {
          setDetails(null);
          retryDatabase();
          showToast(message, 'success');
        }} />}

      {/* Onboarding Drawer */}
      {isDrawerOpen && (
        <div className="drawer-backdrop" onClick={() => { if (!saving) setIsDrawerOpen(false); }}>
          <div className="drawer-panel" onClick={e => e.stopPropagation()}>
            <div className="drawer-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <UserCheck size={20} style={{ color: 'var(--apex-blue-500)' }} />
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>New Employee Onboarding</h3>
              </div>
              <button 
                disabled={saving}
                aria-label="Close onboarding"
                onClick={() => setIsDrawerOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmitNewEmployee} style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
              <div className="drawer-body">
                {saveError && <p role="alert">{saveError}</p>}
                <label className="form-group">Employee role
                  <select className="form-select" required value={formData.role} onChange={event => setFormData({ ...formData, role: event.target.value })}>
                    <option value="">Select a role</option>
                    {directoryRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input 
                    type="text" 
                    className="form-input" 
                    required 
                    placeholder="e.g. Vikram Singhania"
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Corporate Email *</label>
                  <input 
                    type="email" 
                    className="form-input" 
                    required 
                    placeholder="e.g. vikram.s@stocketics.com"
                    value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Contact Phone</label>
                  <input 
                    type="text" 
                    className="form-input" 
                    placeholder="+91 98765 43210"
                    value={formData.phone}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Department</label>
                    <select 
                      className="form-select"
                      value={formData.department}
                      onChange={e => setFormData({ ...formData, department: e.target.value as Department })}
                    >
                      <option value="Equity Research">Equity Research</option>
                      <option value="Advisory Sales">Advisory Sales</option>
                      <option value="IT">IT & Infrastructure</option>
                      <option value="HR">Human Resources</option>
                      <option value="Finance">Finance</option>
                      <option value="Operations">Operations</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Initial Status</label>
                    <select 
                      className="form-select"
                      value={formData.status}
                      onChange={e => setFormData({ ...formData, status: e.target.value as EmployeeStatus })}
                    >
                      <option value="Active">Active (In-Office)</option>
                      <option value="Remote">Remote</option>
                      <option value="Probation">Probationary</option>
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Designation / Role Title</label>
                  <input 
                    type="text" 
                    className="form-input" 
                    placeholder="e.g. Senior Derivative Analyst"
                    value={formData.title}
                    onChange={e => setFormData({ ...formData, title: e.target.value })}
                  />
                </div>
              </div>

              <div className="drawer-footer">
                <button type="button" className="btn btn-secondary" disabled={saving} onClick={() => setIsDrawerOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save employee record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
