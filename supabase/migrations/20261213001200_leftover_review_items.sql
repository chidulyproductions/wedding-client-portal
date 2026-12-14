-- Leftover phase 1 review items (2026-12-13).

-- 1. Seed the to-do template when a wedding is created already switched on,
--    not only when an existing wedding is switched on later.
create or replace function public.seed_todos_on_portal_on()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.portal_on then
    return new;
  end if;
  -- OLD only exists for UPDATE; nested so it is never read on INSERT.
  if tg_op = 'UPDATE' then
    if coalesce(old.portal_on, false) then
      return new;
    end if;
  end if;
  if not exists (select 1 from public.todos where client_id = new.id) then
    insert into public.todos (client_id, owner, body, due_date, private, created_by, sort)
    select new.id, t.owner, t.body,
           case when t.days_before is null or new.wedding_date is null then null
                else new.wedding_date - t.days_before end,
           t.private, 'template', t.sort
    from public.todo_template t;
  end if;
  return new;
end $$;

drop trigger if exists seed_todos_on_portal_on on public.clients;
create trigger seed_todos_on_portal_on
  after insert or update of portal_on on public.clients
  for each row execute function public.seed_todos_on_portal_on();

-- 2. When a wedding is re-dated, move its open template to-dos by the same
--    number of days. Done items, undated items, and items the couple or Chris
--    added themselves keep their dates: those dates were chosen by a person,
--    not worked out from the wedding date. Shifting (rather than recomputing
--    from the template) keeps any change Chris made to a template item's date.
--    Assumes no single UPDATE both switches a wedding on and re-dates it (none
--    does today): that would seed with the new date and then shift it again.
create or replace function public.shift_todos_on_redate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.wedding_date is not null and new.wedding_date is not null
     and new.wedding_date <> old.wedding_date then
    update public.todos
       set due_date = due_date + (new.wedding_date - old.wedding_date)
     where client_id = new.id
       and created_by = 'template'
       and done_at is null
       and due_date is not null;
  end if;
  return new;
end $$;

drop trigger if exists shift_todos_on_redate on public.clients;
create trigger shift_todos_on_redate
  after update of wedding_date on public.clients
  for each row execute function public.shift_todos_on_redate();

revoke all on function public.seed_todos_on_portal_on(), public.shift_todos_on_redate()
  from public, anon, authenticated;

-- 3. member_display_name is only called inside todo_set_done (security
--    definer). Supabase's default privileges had left it callable by any
--    signed-in user.
revoke all on function public.member_display_name(uuid) from public, anon, authenticated;

-- 4. Two active weddings must never share a client_key: they would share song
--    rows and access. Archived weddings may (a past couple re-added as a new
--    row). admin_rename_client already refuses a clash; this also covers a
--    plain insert from the admin page and a restore.
create unique index if not exists clients_client_key_active_key
  on public.clients (client_key) where deleted_at is null;

-- admin_rename_client: the index above now refuses a clash with an active
-- wedding inside the UPDATE, before the function's own check could give its
-- plain message. Catch it and say the same thing.
create or replace function public.admin_rename_client(
  p_id uuid, p_name text default null, p_date date default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  select client_key into v_old from public.clients where id = p_id for update;
  if not found then
    raise exception 'no such wedding' using errcode = 'P0002';
  end if;

  begin
    update public.clients
       set name = coalesce(nullif(btrim(p_name), ''), name),
           wedding_date = coalesce(p_date, wedding_date)
     where id = p_id
    returning client_key into v_new;  -- set by the clients_set_client_key trigger
  exception when unique_violation then
    -- clients_client_key_active_key: another active wedding has the new key.
    -- Same message as the check below, which still covers archived weddings.
    raise exception 'Another wedding already uses that name and date. Nothing was changed.';
  end;

  if v_new is distinct from v_old then
    -- Two renames onto the same key at once wait for each other here.
    perform pg_advisory_xact_lock(hashtext('admin_rename_client:' || v_new));
    if exists (select 1 from public.clients where client_key = v_new and id <> p_id) then
      raise exception 'Another wedding already uses the key %. Nothing was changed.', v_new;
    end if;
    if exists (select 1 from public.wedding_selections where client_key = v_new) then
      raise exception 'Song rows already exist under % (not from this wedding). Nothing was changed.', v_new;
    end if;
    delete from public.spotify_playlists where client_key = v_new;
    update public.wedding_selections set client_key = v_new where client_key = v_old;
    update public.spotify_playlists  set client_key = v_new where client_key = v_old;
  end if;

  return v_new;
end
$$;

