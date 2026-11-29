-- Anonymous, aggregate-only usage counts for the family clean-air planner (optional; see README).
-- Stores no coordinates, no household or health details, no user/device identifiers and no IP address.
-- Written by the server function (api/plan.js) with the project's anon/publishable key, which may only INSERT
-- these four columns. No role except service_role (dashboard/admin) can read rows through the API.

create table public.plan_events (
  id bigint generated always as identity primary key,
  -- hour granularity: enough for usage trends, too coarse to line up with request logs
  created_hour timestamptz not null default date_trunc('hour', now()),
  city text not null check (city ~ '^[A-Za-z][A-Za-z .''-]{1,39}$'),
  engine text not null check (engine in ('rules', 'ai')),
  forecast text not null check (forecast in ('ok', 'unavailable')),
  demo boolean not null -- true when the one-click example was used, so demo runs can be excluded
);

comment on table public.plan_events is 'Anonymous planner usage counts. No location, household details or identifiers.';

alter table public.plan_events enable row level security;

-- Least privilege: Supabase grants new public tables to the API roles by default, so take that back,
-- then allow inserting only the four data columns (id and created_hour always use their defaults).
revoke all on table public.plan_events from anon, authenticated;
grant insert (city, engine, forecast, demo) on table public.plan_events to anon;

-- Row shape is enforced by the column checks and column grants above; there is deliberately no select,
-- update or delete policy, so rows cannot be read or changed through the API.
create policy "anon can add anonymous plan events"
  on public.plan_events
  for insert
  to anon
  with check (created_hour = date_trunc('hour', now()));

-- Optional retention (needs the pg_cron extension):
-- select cron.schedule('plan-events-retention', '0 3 * * *', $$delete from public.plan_events where created_hour < now() - interval '180 days'$$);
