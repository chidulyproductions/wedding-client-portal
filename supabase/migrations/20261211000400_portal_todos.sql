-- Client portal phase 1: shared to-do list.

create table if not exists public.todos (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  owner      text not null check (owner in ('chris', 'couple')),
  body       text not null check (length(btrim(body)) between 1 and 500),
  due_date   date,
  private    boolean not null default false,
  done_at    timestamptz,
  done_by    text,
  created_by text not null,  -- member email, 'chris', or 'template'
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  check (not private or owner = 'chris')
);
create index if not exists todos_client_idx on public.todos (client_id, sort);

create table if not exists public.todo_template (
  id          uuid primary key default gen_random_uuid(),
  owner       text not null check (owner in ('chris', 'couple')),
  body        text not null check (length(btrim(body)) between 1 and 500),
  days_before int check (days_before is null or days_before >= 0),
  private     boolean not null default false,
  sort        int not null default 0,
  check (not private or owner = 'chris')
);

alter table public.todos         enable row level security;
alter table public.todo_template enable row level security;

create policy todos_admin_all on public.todos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy todos_member_read on public.todos
  for select to authenticated using (public.is_member_of_client(client_id) and not private);
create policy todo_template_admin_all on public.todo_template
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Couples write only through the todo_* functions; Chris writes through the
-- admin_todo_* functions. Nobody gets direct insert/update/delete on todos, so
-- RLS never has to tell a member's write apart from an admin's.
revoke all on public.todos, public.todo_template from anon;
revoke insert, update, delete on public.todos from authenticated;
grant select on public.todos to authenticated;
grant select, insert, update, delete on public.todo_template to authenticated;

create or replace function public.admin_todo_upsert(
  p_id uuid, p_client_id uuid, p_owner text, p_body text, p_due date, p_private boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.todos (client_id, owner, body, due_date, private, created_by, sort)
    values (p_client_id, p_owner, btrim(p_body), p_due, coalesce(p_private, false), 'chris',
            coalesce((select max(sort) + 1 from public.todos where client_id = p_client_id), 0))
    returning * into r;
  else
    update public.todos
       set owner = p_owner, body = btrim(p_body), due_date = p_due, private = coalesce(p_private, false)
     where id = p_id
    returning * into r;
  end if;
  return r;
end $$;

create or replace function public.admin_todo_set_done(p_id uuid, p_done boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update public.todos
     set done_at = case when p_done then now() end,
         done_by = case when p_done then 'Chris' end
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.admin_todo_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.todos where id = p_id;
end $$;

create or replace function public.member_display_name(p_client_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select display_name from public.client_members
  where client_id = p_client_id and email = public.jwt_email() and removed_at is null
  limit 1
$$;

create or replace function public.todo_add(p_client_id uuid, p_body text, p_due date default null)
returns public.todos language plpgsql security definer set search_path = public as $$
declare r public.todos;
begin
  if not public.is_member_of_client(p_client_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.todos (client_id, owner, body, due_date, created_by, sort)
  values (p_client_id, 'couple', btrim(coalesce(p_body, '')), p_due, public.jwt_email(),
          coalesce((select max(sort) + 1 from public.todos where client_id = p_client_id), 0))
  returning * into r;
  return r;
end $$;

create or replace function public.todo_set_done(p_id uuid, p_done boolean)
returns public.todos language plpgsql security definer set search_path = public as $$
declare t public.todos; r public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.owner <> 'couple' or t.private then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.todos
     set done_at = case when p_done then now() end,
         done_by = case when p_done then public.member_display_name(t.client_id) end
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.todo_edit(p_id uuid, p_body text, p_due date)
returns public.todos language plpgsql security definer set search_path = public as $$
declare t public.todos; r public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.created_by <> public.jwt_email()
     or t.owner <> 'couple' or t.private then  -- Chris may re-own an item; then it is his, read-only to the couple
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.todos set body = btrim(coalesce(p_body, '')), due_date = p_due
   where id = p_id returning * into r;
  return r;
end $$;

create or replace function public.todo_delete(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.todos;
begin
  select * into t from public.todos where id = p_id;
  if t.id is null or not public.is_member_of_client(t.client_id)
     or t.created_by <> public.jwt_email()
     or t.owner <> 'couple' or t.private then  -- Chris may re-own an item; then it is his, read-only to the couple
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.todos where id = p_id;
end $$;

revoke all on function public.todo_add(uuid, text, date), public.todo_set_done(uuid, boolean),
  public.todo_edit(uuid, text, date), public.todo_delete(uuid), public.member_display_name(uuid),
  public.admin_todo_upsert(uuid, uuid, text, text, date, boolean),
  public.admin_todo_set_done(uuid, boolean), public.admin_todo_delete(uuid) from public, anon;
grant execute on function public.todo_add(uuid, text, date), public.todo_set_done(uuid, boolean),
  public.todo_edit(uuid, text, date), public.todo_delete(uuid),
  public.admin_todo_upsert(uuid, uuid, text, text, date, boolean),
  public.admin_todo_set_done(uuid, boolean), public.admin_todo_delete(uuid) to authenticated;

-- Seed from the template the first time a wedding is switched on.
create or replace function public.seed_todos_on_portal_on()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.portal_on and not coalesce(old.portal_on, false)
     and not exists (select 1 from public.todos where client_id = new.id) then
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
  after update of portal_on on public.clients
  for each row execute function public.seed_todos_on_portal_on();

-- Starter template. Chris edits it in admin; nothing here is final wording.
insert into public.todo_template (owner, body, days_before, private, sort)
select * from (values
  ('couple', 'Pick your ceremony songs (walk down the aisle, recessional)', 90, false, 1),
  ('couple', 'Pick your first dance and any parent dances',                 75, false, 2),
  ('couple', 'Fill in cocktail hour, dinner and dance floor picks',         45, false, 3),
  ('couple', 'Add your do-not-play list',                                   30, false, 4),
  ('couple', 'Upload any family songs or recordings you want played',       30, false, 5),
  ('couple', 'Send your final timeline (or have your planner send it)',     14, false, 6),
  ('chris',  'Review your music picks and flag anything to talk through',   21, false, 7),
  ('chris',  'Confirm load-in time and power with the venue',               10, false, 8),
  ('chris',  'Confirm rentals and gear list',                               14, true,  9),
  ('chris',  'Build the Serato crate and custom edits',                     7,  true,  10)
) v(owner, body, days_before, private, sort)
where not exists (select 1 from public.todo_template);
