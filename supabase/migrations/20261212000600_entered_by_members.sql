-- Couple members are signed in (role 'authenticated') but are clients, not
-- admins. Label a write 'admin' only when the caller really is an admin.
create or replace function public.wedding_selections_set_entered_by_fn()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  v_role := coalesce(auth.role(), '');
  if v_role = 'authenticated' then
    if public.is_admin() then
      NEW.entered_by := 'admin';
    else
      NEW.entered_by := 'client';
    end if;
  elsif v_role = 'anon' then
    NEW.entered_by := 'client';
  elsif v_role = 'service_role' then
    NEW.entered_by := 'system';
  end if;
  -- else: direct psql / unknown role: leave the caller-supplied value as-is.
  return NEW;
end;
$$;
