-- "Wrong email? Change it" on the confirm-your-email screen: the first, never-confirmed
-- account is still holding the username, so signing up again said "username is taken".
-- This frees it, but only for an account that was never confirmed or used, and only when
-- both its email and username are given. Returns nothing, so it reveals nothing.

create or replace function public.release_unconfirmed_username(e text, u text)
returns void language sql security definer set search_path = public as $$
  update public.profiles p set username = null
    from auth.users au
   where au.id = p.id
     and p.username = lower(trim(u))
     and lower(au.email) = lower(trim(e))
     and au.email_confirmed_at is null
     and au.last_sign_in_at is null
     and au.created_at > now() - interval '7 days';
$$;

revoke all on function public.release_unconfirmed_username(text, text) from public;
grant execute on function public.release_unconfirmed_username(text, text) to anon, authenticated;
