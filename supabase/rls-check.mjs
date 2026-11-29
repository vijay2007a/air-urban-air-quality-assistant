// Applies the Air migration to a throwaway in-memory Postgres (PGlite) with Supabase-like roles, then probes privileges.
// Run: npm i --no-save @electric-sql/pglite && node supabase/rls-check.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const migration = readFileSync(process.argv[2] ?? new URL('./migrations/20261128230000_plan_events.sql', import.meta.url), 'utf8');
const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  -- Supabase's defaults: new public tables are fully granted to the API roles
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`);
await db.exec(migration);

const results = [];
async function expect(name, role, sql, shouldPass) {
  let ok, msg = '';
  try { await db.exec(`set role ${role}; ${sql}; reset role;`); ok = shouldPass; }
  catch (e) { await db.exec('reset role;'); ok = !shouldPass; msg = e.message.split('\n')[0]; }
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${msg ? `  — ${msg}` : ''}`);
}
const row = `insert into public.plan_events (city, engine, forecast, demo) values ('Chennai', 'rules', 'ok', true)`;
await expect('anon can insert an anonymous row', 'anon', row, true);
await expect('anon cannot read rows', 'anon', 'select * from public.plan_events', false);
await expect('anon cannot update rows', 'anon', `update public.plan_events set demo = false`, false);
await expect('anon cannot delete rows', 'anon', 'delete from public.plan_events', false);
await expect('anon cannot backdate created_hour', 'anon', `insert into public.plan_events (city, engine, forecast, demo, created_hour) values ('Chennai','rules','ok',true, now() - interval '9 days')`, false);
await expect('anon cannot store junk in city', 'anon', `insert into public.plan_events (city, engine, forecast, demo) values ('<script>alert(1)</script>', 'rules', 'ok', false)`, false);
await expect('anon cannot store an unknown engine', 'anon', `insert into public.plan_events (city, engine, forecast, demo) values ('Delhi', 'gpt', 'ok', false)`, false);
await expect('authenticated has no access', 'authenticated', row, false);
await expect('service_role (admin) can read', 'service_role', 'select count(*) from public.plan_events', true);
const { rows } = await db.query(`select city, engine, forecast, demo, created_hour = date_trunc('hour', now()) as hour_truncated from public.plan_events`);
results.push(`INFO  stored rows: ${JSON.stringify(rows)}`);
console.log(results.join('\n'));
process.exitCode = results.some((r) => r.startsWith('FAIL')) ? 1 : 0;
