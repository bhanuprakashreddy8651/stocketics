import { FunctionsHttpError } from '@supabase/supabase-js';
import type { Role } from '../app/core';
import { supabase } from './supabase';

/* Logins for the role buttons on the login page. They are kept in Supabase, not in this code,
   so they can be changed or switched off without publishing the site again. */
async function ask<T>(body: object): Promise<T> {
  if (!supabase) throw new Error('The CRM is not connected to its database.');
  const { data, error } = await supabase.functions.invoke<T>('role-login', { body });
  if (error instanceof FunctionsHttpError) {
    throw new Error('This account could not be opened. Try again, or sign in with your email.');
  }
  if (error || !data) throw new Error('The accounts could not be reached. Check your internet and try again.');
  return data;
}
export const loadRoles = () => ask<{ roles: Role[] }>({}).then(r => r.roles);
export const loadRoleLogin = (role: Role) => ask<{ email: string; password: string }>({ role });
