import { supabase } from './supabase';

export interface AdminAuditEvent {
  id: string;
  action: string;
  entity_type: string;
  created_at: string;
}

export async function loadAdminActivity(): Promise<AdminAuditEvent[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.from('audit_logs')
    .select('id, action, entity_type, created_at').order('created_at', { ascending: false }).limit(12);
  if (error) throw new Error(error.message);
  return data;
}

export async function repairLeadAssignment(leadId: string, owner: string, employeeId: string, reason: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('admin_reassign_lead', {
    lead_id: leadId, expected_owner: owner || null, employee_id: employeeId, reason,
  });
  if (error?.code === 'PGRST202') throw new Error('Lead reassignment requires the Admin Operations database migration.');
  if (error) throw new Error(error.message);
}
