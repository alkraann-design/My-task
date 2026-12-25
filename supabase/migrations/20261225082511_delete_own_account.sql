-- Lets a signed-in user delete their own account; their data goes with it
-- (every table cascades from auth.users).
--
-- SECURITY DEFINER is needed because users cannot write to auth.users. The
-- function takes no arguments and only ever deletes the caller's own row, and
-- only signed-in users may execute it. The app signs out right after, since
-- existing access tokens stay valid until they expire.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke execute on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;
