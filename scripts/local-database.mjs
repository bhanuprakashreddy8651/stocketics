// Builds a throwaway in-memory copy of the database for tests. It never reads
// .env files and never connects anywhere.
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// The parts of Supabase the migrations expect. The default privileges matter:
// Supabase grants everything on new public objects to the API roles, so a
// migration that forgets to revoke must fail here too.
const SUPABASE = `
create role anon; create role authenticated; create role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key, email text, is_sso_user boolean not null default false,
  email_confirmed_at timestamptz, invited_at timestamptz, last_sign_in_at timestamptz, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated, service_role;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role;
create publication supabase_realtime;
`;

const root = new URL('../supabase/', import.meta.url);

export async function createDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE);
  // schema.sql is the retired base schema. It is safe only on a throwaway copy like this one.
  await db.exec(await fs.readFile(new URL('schema.sql', root), 'utf8'));
  const files = (await fs.readdir(new URL('migrations/', root))).filter(file => file.endsWith('.sql')).sort();
  for (const file of files) {
    try { await db.exec(await fs.readFile(new URL(`migrations/${file}`, root), 'utf8')); }
    catch (error) { throw new Error(`${file}: ${error.message}`); }
  }
  return db;
}

/** Runs one statement as a signed-in API user, so grants and row level security apply. */
export async function as(db, userId, sql, params = []) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? '']);
  await db.exec(`set role ${userId ? 'authenticated' : 'anon'}`);
  try { return await db.query(sql, params); }
  finally { await db.exec('reset role'); }
}

export const ROLES = ['super_admin', 'admin', 'manager', 'team_lead', 'employee', 'finance', 'compliance', 'research', 'hr'];

/** One made-up person per role. The manager manages a team led by the team lead, with the employee in it. */
export async function seed(db) {
  const people = {};
  for (const [index, role] of ROLES.entries()) {
    const person = people[role] = { id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, employee: `emp-${role}` };
    await db.query('insert into auth.users(id, email) values ($1, $2)', [person.id, `${role}@example.test`]);
    await db.query(`insert into public.employees(id, name, email, role, department, status, salary, auth_user_id) values ($1, $2, $3, $4, 'Sales', 'Active', 1000, $5)`,
      [person.employee, `Test ${role}`, `${role}@example.test`, role, person.id]);
    await db.query('insert into public.profiles(id, employee_id, display_name) values ($1, $2, $3)', [person.id, person.employee, `Test ${role}`]);
    await db.query('insert into public.user_roles(user_id, role) values ($1, $2)', [person.id, role]);
  }
  const { rows: [team] } = await db.query(`insert into public.teams(name, manager_user_id, leader_user_id) values ('Test team', $1, $2) returning id`, [people.manager.id, people.team_lead.id]);
  await db.query('insert into public.team_members(team_id, user_id) values ($1, $2)', [team.id, people.employee.id]);
  await db.query(`update public.employees set "managerId" = $1 where id in ($2, $3)`, [people.manager.employee, people.employee.employee, people.team_lead.employee]);
  return { people, teamId: team.id };
}
