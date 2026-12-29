import { supabase } from './supabase';
import type { Department } from '../types';

export function workflowDatabase() {
  if (!supabase) throw new Error('The workflow database is not configured.');
  return supabase;
}

export interface SharedStaffTeam {
  id: string;
  name: string;
  leader_id: string | null;
  manager_id: string | null;
  department: Department;
  created_at: string;
  members: { employeeId: string; joinedAt: string }[];
}

export async function loadStaffTeams(): Promise<SharedStaffTeam[]> {
  const { data, error } = await workflowDatabase().rpc('staff_team_directory');
  if (error) throw new Error(error.message);
  return data ?? [];
}

export interface StaffTeamCandidate {
  employee_id: string;
  employee_name: string;
  department: string | null;
  staff_role: 'team_lead' | 'employee' | 'manager';
}

export async function loadStaffTeamCandidates(leaderId: string): Promise<StaffTeamCandidate[]> {
  const { data, error } = await workflowDatabase().rpc('staff_team_candidates', { selected_leader: leaderId || null });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function createStaffTeam(name: string, leaderId: string, memberIds: string[], managerId: string) {
  const { error } = await workflowDatabase().rpc('create_staff_team', {
    team_name: name, leader_employee_id: leaderId, member_employee_ids: memberIds,
    manager_employee_id: managerId || null,
  });
  if (error) throw new Error(error.message);
}
