import { FunctionsHttpError } from '@supabase/supabase-js';
import type { Role } from '../app/core';
import { supabase } from './supabase';

/* Demo logins for the role buttons on the login page. They are kept in Supabase, not in this code,
   so they can be changed or switched off without publishing the site again. */
async function ask<T>(body: object): Promise<T> {
  if (!supabase) throw new Error('The CRM is not connected to its database.');
  const { data, error } = await supabase.functions.invoke<T>('role-login', { body });
  if (error instanceof FunctionsHttpError) {
    const reason = await (error.context as Response).json().catch(() => null);
    throw new Error(reason?.error || 'The demo login could not be opened. Try again.');
  }
  if (error || !data) throw new Error('The demo logins could not be reached. Check your internet and try again.');
  return data;
}
export const loadDemoRoles = () => ask<{ roles: Role[] }>({}).then(r => r.roles);
export const loadDemoLogin = (role: Role) => ask<{ email: string; password: string }>({ role });
