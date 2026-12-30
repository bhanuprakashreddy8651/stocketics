import { supabase } from './supabase';

export function workflowDatabase() {
  if (!supabase) throw new Error('The CRM is not connected to its database.');
  return supabase;
}
