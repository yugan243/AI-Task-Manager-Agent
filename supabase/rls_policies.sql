-- Row Level Security for JARVIS
-- Run this once in the Supabase SQL Editor. It is safe to run again.
--
-- Why: the frontend ships the public anon key to every browser. Without RLS,
-- anyone holding that key can read and modify every row in these tables.
-- The backend uses the secret key, which bypasses RLS, so it keeps working.

alter table public.tasks         enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.messages      enable row level security;

-- Tasks: users can only see and change their own tasks
drop policy if exists "Users manage own tasks" on public.tasks;
create policy "Users manage own tasks" on public.tasks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Chat sessions: users can only see and change their own sessions
drop policy if exists "Users manage own sessions" on public.chat_sessions;
create policy "Users manage own sessions" on public.chat_sessions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Messages: users can only access messages in sessions they own
drop policy if exists "Users manage messages in own sessions" on public.messages;
create policy "Users manage messages in own sessions" on public.messages
  for all to authenticated
  using (exists (
    select 1 from public.chat_sessions s
    where s.id = session_id and s.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.chat_sessions s
    where s.id = session_id and s.user_id = (select auth.uid())
  ));
