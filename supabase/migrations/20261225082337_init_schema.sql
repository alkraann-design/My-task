-- Personal task data: every row belongs to exactly one user, who alone can see it.
-- Ids are generated on the device (the app works offline), so the primary key is
-- (user_id, id): two users can never collide or touch each other's rows.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Roles (life areas: study, work, home…) ------------------------------------
create table public.roles (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  name text not null check (length(name) <= 200),
  color text not null default '#4f46e5',
  weekly_hours_budget numeric(5, 1) not null default 0 check (weekly_hours_budget between 0 and 168),
  goals jsonb not null default '[]'::jsonb check (jsonb_typeof(goals) = 'array'),
  archived boolean not null default false,
  position integer not null default 0,  -- the person's own order
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Tasks -----------------------------------------------------------------------
create table public.tasks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  role_id text,                       -- null = still in the inbox
  title text not null check (length(title) <= 1000),
  notes text,
  est_minutes integer not null default 30 check (est_minutes between 1 and 10080),
  deadline timestamptz,
  importance smallint not null default 2 check (importance between 1 and 3),
  goal_id text,
  context text,
  energy text check (energy in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  depends_on text[] not null default '{}',
  postpone_count integer not null default 0 check (postpone_count >= 0),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Calendar blocks: scheduled tasks and fixed events ------------------------------
create table public.blocks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  role_id text,
  task_id text,
  title text check (length(title) <= 500),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  locked boolean not null default false,
  rest boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  check (ends_at > starts_at)
);
create index blocks_user_starts_idx on public.blocks (user_id, starts_at);

-- Rescheduling suggestions shown, for the success metrics ---------------------------
create table public.suggestion_log (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  at timestamptz not null,
  trigger text not null check (trigger in ('cancelled', 'postponed', 'ended-early', 'deleted')),
  window_start timestamptz not null,
  window_end timestamptz not null,
  candidate_task_ids text[] not null default '{}',
  outcome text not null check (outcome in ('accepted', 'rest', 'dismissed', 'pending')),
  chosen_task_ids text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Per-user preferences (working hours, daily load…) --------------------------------
create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);

-- updated_at, RLS and grants for every table ------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['roles', 'tasks', 'blocks', 'suggestion_log', 'user_settings'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);

    execute format('create policy "own rows: select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows: delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);

    -- Signed-in users only; anonymous visitors get nothing.
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

revoke execute on function public.set_updated_at() from public, anon, authenticated;
