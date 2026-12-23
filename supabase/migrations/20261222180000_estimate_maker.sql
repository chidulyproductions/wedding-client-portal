-- Estimate and invoice maker: packages Chris builds in the portal instead of Wave
-- (docs/designs/estimate-invoice-maker.md). A row with a number is portal-made; typed
-- and Wave rows have none and behave as before.
alter table public.estimates
  add column number       text,
  add column kind         text check (kind in ('estimate', 'invoice')),
  add column subhead      text check (length(subhead) <= 300),   -- null: written from the wedding's date and venue
  add column memo         text check (length(memo) <= 3000),
  add column issued_on    date,
  add column expires_on   date,
  add column published_at timestamptz,                           -- null: a draft the couple can't see
  add column revision     int not null default 0,
  add constraint estimates_number_unique unique (number),
  -- One document lives in one tool for life.
  add constraint estimates_portal_or_wave check (number is null or wave_id is null),
  add constraint estimates_portal_fields check (number is null
    or (kind is not null and issued_on is not null and expires_on is not null and expires_on >= issued_on and deposit <= total)),
  add constraint estimates_invoice_shown check (kind is distinct from 'invoice' or published_at is not null);
create unique index estimates_one_portal_invoice on public.estimates (client_id) where kind = 'invoice';

-- ── Price list and package templates: Chris only ──
create table public.price_list_items (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 1000),
  unit_price  numeric(10,2) not null,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create unique index price_list_items_name on public.price_list_items (lower(trim(name)));
create table public.package_templates (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  items      jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  discounts  jsonb not null default '[]'::jsonb check (jsonb_typeof(discounts) = 'array' and jsonb_array_length(discounts) <= 20),
  memo       text check (length(memo) <= 3000),
  created_at timestamptz not null default now()
);
create unique index package_templates_name on public.package_templates (lower(trim(name)));
-- Numbers a couple has seen. Never given to another package, even after a delete.
create table public.used_estimate_numbers (number text primary key);
alter table public.used_estimate_numbers enable row level security;
revoke all on public.used_estimate_numbers from anon, authenticated;
alter table public.price_list_items enable row level security;
alter table public.package_templates enable row level security;
create policy price_list_admin on public.price_list_items for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy package_templates_admin on public.package_templates for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.price_list_items, public.package_templates from anon;
grant select, insert, update, delete on public.price_list_items, public.package_templates to authenticated;

-- ── A draft is Chris's alone ──
drop policy estimates_member_read on public.estimates;
create policy estimates_member_read on public.estimates
  for select to authenticated using (public.is_member_of_client(client_id) and (number is null or published_at is not null));

-- ── The total is always the lines and discounts, whoever writes the row ──
-- A money or quantity value with at most two decimals, or null when it isn't one.
create or replace function public.two_decimals(p jsonb)
returns numeric language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p) = 'number' and abs((p#>>'{}')::numeric) < 1000000
                   and (p#>>'{}')::numeric = round((p#>>'{}')::numeric, 2) then (p#>>'{}')::numeric end
$$;

create or replace function public.check_portal_estimate()
returns trigger language plpgsql set search_path = public as $$
declare
  x jsonb; v_qty numeric; v_price numeric; v_pct numeric; v_amount numeric;
  v_sub numeric := 0; v_off numeric := 0; v_items jsonb := '[]'; v_discounts jsonb := '[]';
begin
  if tg_op = 'UPDATE' and (new.number, new.client_id) is distinct from (old.number, old.client_id)
     and old.number is not null then
    raise exception 'A package keeps its number and its wedding.' using errcode = '22023';
  end if;
  if new.number is null then
    return new;
  end if;
  if jsonb_typeof(new.items) <> 'array' or jsonb_array_length(new.items) = 0 then
    raise exception 'Add at least one line.' using errcode = '22023';
  elsif jsonb_array_length(new.items) > 100 or jsonb_array_length(new.discounts) > 20 then
    raise exception 'A package holds 100 lines and 20 discounts at most.' using errcode = '22023';
  end if;
  for x in select value from jsonb_array_elements(new.items) loop
    v_qty := public.two_decimals(x->'qty');
    v_price := public.two_decimals(x->'unitPrice');
    if length(trim(coalesce(x->>'name', ''))) not between 1 and 120 then
      raise exception 'Every line needs a name (120 characters at most).' using errcode = '22023';
    elsif length(coalesce(x->>'description', '')) > 1000 then
      raise exception 'The description of % is too long (1,000 characters at most).', x->>'name' using errcode = '22023';
    elsif v_qty is null or v_qty <= 0 then
      raise exception 'Check the quantity of %: a number over 0, with two decimals at most.', x->>'name' using errcode = '22023';
    elsif v_price is null then
      raise exception 'Check the price of %: dollars and cents.', x->>'name' using errcode = '22023';
    end if;
    v_sub := v_sub + round(v_qty * v_price, 2);
    v_items := v_items || jsonb_build_object('name', trim(x->>'name'), 'description', trim(coalesce(x->>'description', '')),
                                             'qty', v_qty, 'unitPrice', v_price);
  end loop;
  for x in select value from jsonb_array_elements(new.discounts) loop
    v_pct := null;
    if x ? 'percent' then
      v_pct := public.two_decimals(x->'percent');
      v_amount := case when v_pct > 0 and v_pct <= 100 then round(v_sub * v_pct / 100, 2) end;
    else
      v_amount := public.two_decimals(x->'amount');
    end if;
    if v_amount is null or v_amount < 0 or length(coalesce(x->>'name', '')) > 120 then
      raise exception 'Check the discount: dollars, or a percentage up to 100.' using errcode = '22023';
    end if;
    v_off := v_off + v_amount;
    v_discounts := v_discounts || jsonb_strip_nulls(jsonb_build_object(
      'name', coalesce(nullif(trim(x->>'name'), ''), 'Discount'), 'percent', v_pct, 'amount', v_amount));
  end loop;
  new.items := v_items;
  new.discounts := v_discounts;
  new.total := v_sub - v_off;
  if new.total < 0 then
    raise exception 'The discounts bring the total below zero.' using errcode = '22023';
  elsif new.deposit > new.total then
    raise exception 'The deposit can''t be more than the total.' using errcode = '22023';
  elsif new.expires_on < new.issued_on then
    raise exception 'It can''t expire before its own date.' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' then
    new.revision := 1;
  elsif (new.label, new.items, new.discounts, new.deposit, new.subhead, new.memo, new.issued_on, new.expires_on)
        is distinct from (old.label, old.items, old.discounts, old.deposit, old.subhead, old.memo, old.issued_on, old.expires_on) then
    new.revision := old.revision + 1;
  else
    new.revision := old.revision;
  end if;
  return new;
end $$;
create trigger check_portal_estimate before insert or update on public.estimates
  for each row execute function public.check_portal_estimate();

-- An invoice is turned back into an estimate first. When the whole wedding is being
-- deleted its row is already gone here, and that goes through.
create or replace function public.keep_portal_invoice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.number is not null and old.kind = 'invoice' and exists (select 1 from public.clients where id = old.client_id) then
    raise exception 'This is their invoice. Turn it back into an estimate first.' using errcode = '22023';
  end if;
  return old;
end $$;
create trigger keep_portal_invoice before delete on public.estimates
  for each row execute function public.keep_portal_invoice();

-- ── The invoice's deposit and balance lines follow it ──
-- p_deposit, p_due: the package's deposit or expiration date changed in this save. Any
-- other edit leaves the deposit line as it is, with whatever Chris changed on it by hand.
create or replace function public.sync_portal_lines(p_id uuid, p_deposit boolean, p_due boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  e public.estimates; c public.clients; d public.payments;
  v_today date := (now() at time zone 'America/Los_Angeles')::date;
  v_sort int; v_count int; v_deposits numeric;
begin
  select * into e from public.estimates where id = p_id;
  select * into c from public.clients where id = e.client_id;
  -- Held until the end, so a line can't be marked paid halfway.
  perform 1 from public.payments where client_id = e.client_id for update;
  select coalesce(max(sort), 0), count(*) filter (where kind = 'deposit') into v_sort, v_count
    from public.payments where client_id = e.client_id;

  if v_count = 0 and p_deposit and e.deposit > 0 then
    insert into public.payments (client_id, kind, label, amount, due_date, sort)
    values (e.client_id, 'deposit', 'Deposit', e.deposit, e.expires_on, v_sort + 1);
  elsif v_count = 1 then
    -- The one deposit line is used, not doubled. A paid one, or a deposit Chris split, is never touched.
    select * into d from public.payments where client_id = e.client_id and kind = 'deposit';
    if d.paid_on is null and p_deposit and e.deposit = 0 then
      delete from public.payments where id = d.id;
    elsif d.paid_on is null then
      update public.payments
         set amount = case when p_deposit then e.deposit else amount end, due_date = case when p_due then e.expires_on else due_date end
       where id = d.id;
    end if;
  end if;

  -- An unpaid balance has no amount: every page works it out from the total and the deposit
  -- lines. So one typed by hand, or frozen by Mark paid and then Mark unpaid, is cleared.
  select coalesce(sum(amount), 0) into v_deposits from public.payments where client_id = e.client_id and kind = 'deposit';
  if e.total > v_deposits then
    insert into public.payments (client_id, kind, label, due_date, sort)
    values (e.client_id, 'balance', 'Balance', public.balance_due_on(c.wedding_date, c.balance_days, null, v_today), v_sort + 2)
    on conflict (client_id) where kind = 'balance' do update
      set due_date = coalesce(payments.due_date, excluded.due_date),
          amount = case when payments.paid_on is not null then payments.amount end;
  else
    delete from public.payments where client_id = e.client_id and kind = 'balance' and paid_on is null;
  end if;
end $$;
revoke all on function public.sync_portal_lines(uuid, boolean, boolean) from public, anon, authenticated;

-- An invoice is always the chosen package: the balance is worked out from it.
create or replace function public.keep_invoice_chosen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.estimates where client_id = new.id and kind = 'invoice' and id is distinct from new.chosen_estimate_id) then
    raise exception 'This wedding has an invoice. Turn it back into an estimate before changing the pick.' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger keep_invoice_chosen before update of chosen_estimate_id on public.clients
  for each row when (new.chosen_estimate_id is distinct from old.chosen_estimate_id) execute function public.keep_invoice_chosen();
revoke all on function public.keep_invoice_chosen() from public, anon, authenticated;

-- ── Chris's four buttons ──
create or replace function public.save_portal_estimate(p_client_id uuid, p_id uuid, p_doc jsonb, p_revision int)
returns public.estimates language plpgsql security definer set search_path = public as $$
declare
  e public.estimates; v_label text := trim(coalesce(p_doc->>'label', '')); v_deposit numeric := public.two_decimals(p_doc->'deposit');
  old_e public.estimates; v_base text; v_number text; v_n int := 1; v_paid boolean;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 80 then
    raise exception 'A name needs 1 to 80 characters.' using errcode = '22023';
  elsif v_deposit is null or v_deposit < 0 then
    raise exception 'Check the deposit: dollars and cents.' using errcode = '22023';
  end if;

  if p_id is null then
    -- Two saves at once take turns, so they can't be given one number.
    perform pg_advisory_xact_lock(hashtext('estimate-number'));
    select 'CD-' || to_char(coalesce(wedding_date, (now() at time zone 'America/Los_Angeles')::date), 'YYMMDD') into v_base
      from public.clients where id = p_client_id;
    if v_base is null then
      raise exception 'That wedding was not found.' using errcode = 'P0002';
    end if;
    v_base := v_base || case lower(v_label) when 'basic' then '-B' when 'advanced' then '-A' when 'pro' then '-P' else '' end;
    v_number := v_base;
    while exists (select 1 from public.estimates where number = v_number)
       or exists (select 1 from public.used_estimate_numbers where number = v_number)
       or exists (select 1 from public.contracts where fields->>'wave_invoice_no' = v_number) loop
      v_n := v_n + 1;
      v_number := v_base || case when v_base ~ '[A-Z]$' then '' else '-' end || v_n;
    end loop;
    insert into public.estimates (client_id, number, kind, label, total, deposit, items, discounts, subhead, memo, issued_on, expires_on, sort)
    values (p_client_id, v_number, 'estimate', v_label, 0, v_deposit, coalesce(p_doc->'items', '[]'), coalesce(p_doc->'discounts', '[]'),
            nullif(trim(p_doc->>'subhead'), ''), nullif(trim(p_doc->>'memo'), ''), (p_doc->>'issued_on')::date, (p_doc->>'expires_on')::date,
            (select coalesce(max(sort), 0) + 1 from public.estimates where client_id = p_client_id))
    returning * into e;
    return e;
  end if;

  select * into e from public.estimates where id = p_id and client_id = p_client_id and number is not null for update;
  if not found then
    raise exception 'That package was not found.' using errcode = 'P0002';
  elsif e.revision is distinct from p_revision then
    raise exception 'This package changed since you opened it. Close and reopen to see the new version.' using errcode = '40001';
  end if;
  old_e := e;
  -- Money already received doesn't move with an add-on.
  v_paid := e.kind = 'invoice' and exists (select 1 from public.payments where client_id = p_client_id and kind = 'deposit' and paid_on is not null);
  update public.estimates
     set label = v_label, deposit = case when v_paid then e.deposit else v_deposit end,
         items = coalesce(p_doc->'items', '[]'), discounts = coalesce(p_doc->'discounts', '[]'),
         subhead = nullif(trim(p_doc->>'subhead'), ''), memo = nullif(trim(p_doc->>'memo'), ''),
         issued_on = (p_doc->>'issued_on')::date, expires_on = (p_doc->>'expires_on')::date
   where id = p_id
  returning * into e;
  if e.kind = 'invoice' then
    perform public.sync_portal_lines(p_id, e.deposit <> old_e.deposit, e.expires_on <> old_e.expires_on);
  end if;
  return e;
end $$;

create or replace function public.publish_portal_estimate(p_id uuid, p_show boolean)
returns void language plpgsql security definer set search_path = public as $$
declare e public.estimates;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- The wedding's row first, as choose_estimate does, so a pick can't land on a package being hidden.
  perform 1 from public.clients where id = (select client_id from public.estimates where id = p_id) for update;
  select * into e from public.estimates where id = p_id and number is not null for update;
  if not found then
    raise exception 'That package was not found.' using errcode = 'P0002';
  end if;
  if not p_show then
    if e.kind = 'invoice' then
      raise exception 'This is their invoice, so it can''t be hidden.' using errcode = '22023';
    elsif exists (select 1 from public.clients where id = e.client_id and chosen_estimate_id = p_id) then
      raise exception 'They chose this package. Clear the pick first.' using errcode = '22023';
    end if;
  end if;
  update public.estimates set published_at = case when p_show then coalesce(published_at, clock_timestamp()) end where id = p_id;
  if p_show then
    insert into public.used_estimate_numbers values (e.number) on conflict do nothing;
  end if;
end $$;

create or replace function public.make_portal_invoice(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.estimates; v_now timestamptz := clock_timestamp();
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into e from public.estimates where id = p_id and number is not null;
  if not found then
    raise exception 'That package was not found.' using errcode = 'P0002';
  end if;
  -- The wedding's row first, as choose_estimate does, so a pick can't land halfway.
  perform 1 from public.clients where id = e.client_id for update;
  select * into e from public.estimates where id = p_id for update;
  if e.kind = 'invoice' then
    return;  -- pressed twice
  elsif e.published_at is null then
    raise exception 'Show it to the couple first.' using errcode = '22023';
  elsif e.expires_on < (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'This estimate has expired. Edit it and give it a new expiration date first.' using errcode = '22023';
  elsif exists (select 1 from public.estimates where client_id = e.client_id and wave_kind = 'invoice')
     or exists (select 1 from public.payments where client_id = e.client_id and (wave_id is not null or wave_url is not null)) then
    raise exception 'This wedding is already invoiced in Wave. Keep it there, or remove the Wave lines first.' using errcode = '22023';
  elsif exists (select 1 from public.estimates where client_id = e.client_id and kind = 'invoice') then
    raise exception 'This wedding already has an invoice. Turn that one back into an estimate first.' using errcode = '22023';
  end if;
  update public.estimates set kind = 'invoice' where id = p_id;
  -- Chris's own pick never emails Chris; one the couple already made keeps its time and name.
  update public.clients
     set chosen_estimate_id = p_id, chosen_at = v_now, chosen_by = 'Chris', pick_notified_at = v_now
   where id = e.client_id and chosen_estimate_id is distinct from p_id;
  perform public.sync_portal_lines(p_id, true, true);
end $$;

create or replace function public.unmake_portal_invoice(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e public.estimates;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into e from public.estimates where id = p_id and number is not null and kind = 'invoice' for update;
  if not found then
    raise exception 'That invoice was not found.' using errcode = 'P0002';
  elsif exists (select 1 from public.payments where client_id = e.client_id and paid_on is not null and kind <> 'extra') then
    raise exception 'Part of this invoice is paid, so it stays an invoice.' using errcode = '22023';
  end if;
  update public.estimates set kind = 'estimate' where id = p_id;
  delete from public.payments where client_id = e.client_id and kind in ('deposit', 'balance') and paid_on is null and wave_id is null;
end $$;

revoke all on function public.save_portal_estimate(uuid, uuid, jsonb, int), public.publish_portal_estimate(uuid, boolean),
  public.make_portal_invoice(uuid), public.unmake_portal_invoice(uuid) from public, anon;
grant execute on function public.save_portal_estimate(uuid, uuid, jsonb, int), public.publish_portal_estimate(uuid, boolean),
  public.make_portal_invoice(uuid), public.unmake_portal_invoice(uuid) to authenticated;
revoke all on function public.check_portal_estimate(), public.keep_portal_invoice() from public, anon, authenticated;

-- ── The couple's pick: not a draft, not expired, not once there is an invoice ──
-- p_revision: the version on their screen, so a price that changed since can't be chosen
-- unseen. A page opened before this release doesn't send it.
drop function public.choose_estimate(uuid);
create function public.choose_estimate(p_estimate_id uuid, p_revision int default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  e        public.estimates;
  v_client uuid;
  v_stage  text;
  v_name   text;
begin
  select client_id into v_client from public.estimates where id = p_estimate_id;
  if v_client is null or not public.is_member_of_client(v_client) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- Read after the lock, so nothing below can change before the pick is saved.
  select stage into v_stage from public.clients where id = v_client for update;
  select * into e from public.estimates where id = p_estimate_id for update;
  if not found or (e.number is not null and e.published_at is null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_stage <> 'quoted'
     or exists (select 1 from public.estimates where client_id = v_client and kind = 'invoice') then
    raise exception 'Your package is set. Ask Chris if you want to change it.' using errcode = '42501';
  end if;
  -- Choosing the package already chosen changes nothing (and so sends no second email).
  if exists (select 1 from public.clients where id = v_client and chosen_estimate_id = p_estimate_id) then
    return;
  end if;
  if e.number is not null and e.expires_on < (now() at time zone 'America/Los_Angeles')::date then
    raise exception 'This estimate has expired. Ask Chris for a new one.' using errcode = '22023';
  elsif p_revision is not null and e.number is not null and p_revision <> e.revision then
    raise exception 'This package changed since you opened the page. Reload to see the new version.' using errcode = '22023';
  end if;
  select display_name into v_name from public.client_members
   where client_id = v_client and email = public.jwt_email() and removed_at is null
   limit 1;
  update public.clients
     -- clock_timestamp, not now(): a changed pick inside one transaction must
     -- still get a new time, or claim_pick_notice would treat it as already noticed.
     set chosen_estimate_id = p_estimate_id, chosen_at = clock_timestamp(), chosen_by = v_name
   where id = v_client;
end;
$$;
revoke all on function public.choose_estimate(uuid, int) from public, anon;
grant execute on function public.choose_estimate(uuid, int) to authenticated;
