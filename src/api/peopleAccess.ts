import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

export const peopleRoles = ['employee', 'team_lead', 'manager', 'hr', 'senior_hr', 'admin', 'super_admin'] as const;
export type PeopleRole = typeof peopleRoles[number];
export const peopleRoleLabels: Record<PeopleRole, string> = {
  employee: 'Employee', team_lead: 'Team leader', manager: 'Manager', hr: 'HR',
  senior_hr: 'Senior HR', admin: 'Administrator', super_admin: 'Super administrator',
};

export function directoryRole(value: string | undefined): PeopleRole | undefined {
  const normalized = value?.trim().toLowerCase().replace(/[ -]+/g, '_');
  const role = normalized === 'team_leader' ? 'team_lead' : normalized === 'human_resources' ? 'hr' : normalized === 'administrator' ? 'admin' : normalized;
  return peopleRoles.find(candidate => candidate === role);
}

export interface PersonAccess {
  id: string;
  email: string | null;
  name: string;
  employeeId: string | null;
  revision: string;
  disabled: boolean;
  roles: string[];
  teamIds: string[];
  managedTeamIds: string[];
}

export interface PeopleDirectory {
  actorId: string;
  superAdmin: boolean;
  seniorHr?: boolean;
  people: PersonAccess[];
  teams: { id: string; name: string }[];
  employees: { id: string; name: string; role?: string; email?: string }[];
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

export async function loadPeopleDirectory(staffOnly = false): Promise<PeopleDirectory> {
  const { data, error } = await client().rpc(staffOnly ? 'hr_invite_directory' : 'people_directory');
  if (error) throw new Error(error.message);
  return data as PeopleDirectory;
}

export async function createPeopleTeam(name: string, manager: string) {
  const { error } = await client().rpc('people_create_team', { team_name: name, manager: manager || null });
  if (error) throw new Error(error.message);
}

export async function changePersonAccess(person: PersonAccess, action: 'role' | 'team' | 'deactivate', role: PeopleRole | null, team: string | null) {
  const { error } = await client().rpc('people_change', {
    target: person.id, action, new_role: role, new_team: team, revision: person.revision,
  });
  if (error) throw new Error(error.message);
}

// HR deactivation: blocks CRM sign-in for the linked account and marks the
// employee Inactive (or reverses both). See 20261224_hr_employee_deactivation.sql.
export async function setEmployeeAccess(employeeId: string, active: boolean): Promise<string> {
  const { data, error } = await client().rpc('hr_set_employee_access', { employee: employeeId, active });
  if (error) {
    if (error.code === 'PGRST202') throw new Error('Deactivation is not set up in the database yet. Apply the 20261224_hr_employee_deactivation migration.');
    throw new Error(error.message);
  }
  return data as string;
}

export async function invitePerson(email: string, role: PeopleRole, employeeId: string) {
  const { data, error } = await client().functions.invoke<{ invited: boolean }>('people-invite', {
    body: { email, role, employeeId },
  });
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    throw new Error(body?.error || 'The invitation service is unavailable.');
  }
  if (error || !data) throw new Error('The invitation service is unavailable.');
  return data;
}
