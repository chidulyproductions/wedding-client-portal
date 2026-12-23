-- Payment records: one private row per payment or refund, whichever tool took it
-- (docs/designs/payment-records.md). payments holds the lines a couple sees; this
-- holds the money that actually arrived, so a year can be added up without
-- counting anything twice.
create table public.payment_records (
  id          bigint generated always as identity primary key,
  -- Deleting a wedding for good deletes its records too (Chris, 2026-12-22).
  client_id   uuid not null references public.clients(id) on delete cascade,
  line_id     uuid references public.payments(id) on delete set null,
  source      text not null check (source in ('manual', 'wave', 'stripe')),
  -- The payment's own id where it came from; a typed line's id for 'manual'.
  source_id   text not null check (length(source_id) between 1 and 200),
  source_doc  text check (length(source_doc) <= 200),  -- the Wave invoice's id
  received_on date not null,
  amount      numeric(10,2) not null check (amount <> 0),  -- what the couple paid; a refund is negative
  note        text check (length(note) <= 500),        -- how it was paid (Wave), or the typed line's note
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- A record is crossed out, never deleted, so a correction leaves a trace.
  voided_at   timestamptz,
  void_reason text
);
-- The same payment can't be recorded twice while it stands.
create unique index payment_records_once on public.payment_records (source, source_id) where voided_at is null;
create index payment_records_client_idx on public.payment_records (client_id);
create index payment_records_line_idx on public.payment_records (line_id);

alter table public.payment_records enable row level security;
create policy payment_records_admin_read on public.payment_records
  for select to authenticated using (public.is_admin());
-- Read-only even for the admin: the trigger, the pull and cross_out_payment_record
-- are the only writers.
revoke all on public.payment_records from anon, authenticated;
grant select on public.payment_records to authenticated;

-- ── Lines Chris types ──
-- A trigger, so Mark paid, Mark unpaid, Edit, Add and Delete all keep the record
-- in step in the same transaction. A line on a Wave invoice is left out: Wave's
-- payment is the record, and a second one here would count the money twice.
create or replace function public.record_typed_line()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_reason text;
begin
  -- A rename or a new due date is not a payment change, and must not bring back a
  -- record Chris crossed out.
  if tg_op = 'UPDATE' and (new.client_id, new.wave_id, new.paid_on, new.amount, new.note)
       is not distinct from (old.client_id, old.wave_id, old.paid_on, old.amount, old.note) then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_reason := 'line deleted';
  elsif new.wave_id is not null then
    v_reason := 'now on a Wave invoice';
  elsif new.paid_on is null then
    v_reason := 'marked unpaid';
  elsif coalesce(new.amount, 0) = 0 then
    v_reason := 'no amount';
  elsif exists (select 1 from public.payment_records
                 where line_id = new.id and source = 'stripe' and voided_at is null) then
    v_reason := 'paid through Stripe';
  end if;

  if v_reason is not null then
    update public.payment_records
       set voided_at = clock_timestamp(), void_reason = v_reason, updated_at = clock_timestamp()
     where source = 'manual' and voided_at is null
       and source_id = (case when tg_op = 'DELETE' then old.id else new.id end)::text;
    return null;
  end if;

  insert into public.payment_records (client_id, line_id, source, source_id, received_on, amount, note)
  values (new.client_id, new.id, 'manual', new.id::text, new.paid_on, new.amount, new.note)
  on conflict (source, source_id) where voided_at is null do update
     set client_id = excluded.client_id, received_on = excluded.received_on,
         amount = excluded.amount, note = excluded.note, updated_at = clock_timestamp()
   where (payment_records.client_id, payment_records.received_on, payment_records.amount, payment_records.note)
         is distinct from (excluded.client_id, excluded.received_on, excluded.amount, excluded.note);
  return null;
end $$;
revoke all on function public.record_typed_line() from public, anon, authenticated;

create trigger record_typed_line
  after insert or update or delete on public.payments
  for each row execute function public.record_typed_line();

-- ── Pull from Wave ──
-- p_rows is every payment Wave shows on the invoice now: [{id, date, amount, method}].
-- One transaction: new ones are added, changed ones follow Wave, and ones Wave no
-- longer has are crossed out. {id, held: true} is a payment Wave shows as something
-- other than paid: it is never added, and one already recorded is left for Chris to
-- check. Returns how many of those there are.
create or replace function public.sync_wave_records(
  p_client_id uuid, p_doc_id text, p_rows jsonb, p_read_at timestamptz default clock_timestamp())
returns int language plpgsql security definer set search_path = public as $$
begin
  if p_doc_id is null or p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'sync_wave_records needs an invoice id and a list' using errcode = '22023';
  end if;
  -- Two pulls of one invoice at once take turns.
  perform pg_advisory_xact_lock(hashtext('payment_records:' || p_doc_id));

  -- Wave was read before another pull saved its changes: the newer one stands.
  if exists (select 1 from public.payment_records
              where source = 'wave' and source_doc = p_doc_id and updated_at > p_read_at) then
    return 0;
  end if;

  update public.payment_records r
     set voided_at = clock_timestamp(), void_reason = 'no longer in Wave', updated_at = clock_timestamp()
   where r.source = 'wave' and r.source_doc = p_doc_id and r.voided_at is null
     and not exists (select 1 from jsonb_array_elements(p_rows) x where x->>'id' = r.source_id);

  insert into public.payment_records (client_id, source, source_id, source_doc, received_on, amount, note)
  select p_client_id, 'wave', x->>'id', p_doc_id, (x->>'date')::date, (x->>'amount')::numeric, x->>'method'
    from jsonb_array_elements(p_rows) x
   where not coalesce((x->>'held')::boolean, false)
  -- client_id too: wave-sync refuses an invoice another wedding still uses, so a
  -- different wedding here means the first pull was into the wrong one.
  on conflict (source, source_id) where voided_at is null do update
     set client_id = excluded.client_id, source_doc = excluded.source_doc, received_on = excluded.received_on,
         amount = excluded.amount, note = excluded.note, updated_at = clock_timestamp()
   where (payment_records.client_id, payment_records.source_doc, payment_records.received_on, payment_records.amount, payment_records.note)
         is distinct from (excluded.client_id, excluded.source_doc, excluded.received_on, excluded.amount, excluded.note);

  return (select count(*)::int
            from jsonb_array_elements(p_rows) x
            join public.payment_records r on r.source = 'wave' and r.source_id = x->>'id' and r.voided_at is null
           where coalesce((x->>'held')::boolean, false));
end $$;
revoke all on function public.sync_wave_records(uuid, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.sync_wave_records(uuid, text, jsonb, timestamptz) to service_role;

-- ── Cross out by hand ──
-- For the same money recorded from two places: a typed line that is also in Wave,
-- or a payment on an invoice since deleted there, which no pull can reach.
create or replace function public.cross_out_payment_record(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(length(trim(p_reason)), 0) not between 1 and 200 then
    raise exception 'Give a short reason.' using errcode = '22023';
  end if;
  update public.payment_records
     set voided_at = clock_timestamp(), void_reason = trim(p_reason), updated_at = clock_timestamp()
   where id = p_id and voided_at is null;
  if not found then
    raise exception 'That record is already crossed out.' using errcode = 'P0002';
  end if;
end $$;
revoke all on function public.cross_out_payment_record(bigint, text) from public, anon;
grant execute on function public.cross_out_payment_record(bigint, text) to authenticated;

-- Typed lines already paid. Lines on a Wave invoice fill in on their next pull.
insert into public.payment_records (client_id, line_id, source, source_id, received_on, amount, note)
select client_id, id, 'manual', id::text, paid_on, amount, note
  from public.payments
 where wave_id is null and paid_on is not null and coalesce(amount, 0) <> 0;
