-- "Welcome Danielle" on the portal's Home (Chris, 2026-12-21): the signed-in
-- person's own name on this wedding, as Chris typed it in the Portal panel.
-- member_display_name (20261211000400) stays internal; this wrapper answers
-- only for a wedding the caller belongs to right now, and only their own name.
create or replace function public.my_display_name(p_client_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select public.member_display_name(p_client_id)
  where public.is_member_of_client(p_client_id)
$$;
revoke all on function public.my_display_name(uuid) from public, anon;
grant execute on function public.my_display_name(uuid) to authenticated, service_role;
