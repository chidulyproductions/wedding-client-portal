-- Contract template wedding-2026-v3 (Chris, 2026-12-22; docs/designs/contract-v3-review.md):
-- two new saved terms, and the balance due 30 days before the event instead of 7.
-- Both terms are nullable so v1 and v2 rows still read back; the admin page and
-- contract-issue refuse to issue v3 until they are filled in.
alter table public.contract_terms
  add column balance_due_days int check (balance_due_days between 1 and 365),
  add column refund_due_days  int check (refund_due_days > 0);

-- How many days before the event this wedding's balance is due. Weddings already
-- here agreed to 7, so they keep it; new ones start at 30.
alter table public.clients
  add column balance_days int not null default 7 check (balance_days between 1 and 365);
alter table public.clients alter column balance_days set default 30;

-- When a balance is due: p_days before the wedding. Inside that window there is no
-- such day left, so a due date already set for this window stays (an overdue balance
-- must stay overdue), and otherwise it is due today (contract section 3: a booking
-- that close owes the full fee at signing). wave-sync/plan.ts has the same rule.
create or replace function public.balance_due_on(p_wedding date, p_days int, p_current date, p_today date)
returns date language sql immutable set search_path = public as $$
  select case
    when p_wedding - p_days >= p_today then p_wedding - p_days
    when p_current between p_wedding - p_days and p_wedding then p_current
    else greatest(p_wedding - p_days, least(p_today, p_wedding))
  end;
$$;

-- Re-dating a wedding moves its unpaid balance by the wedding's own number.
create or replace function public.move_balance_on_redate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.wedding_date is not null and new.wedding_date is distinct from old.wedding_date then
    update public.payments
       set due_date = public.balance_due_on(new.wedding_date, new.balance_days, due_date,
                                            (now() at time zone 'America/Los_Angeles')::date)
     where client_id = new.id
       and kind = 'balance'
       and paid_on is null;
  end if;
  return new;
end $$;

-- Issuing a contract is what changes a wedding's balance date, so the portal and
-- the contract never disagree. Terms from before v3 carry no number: no change.
create or replace function public.admin_issue_contract(
  p_client_id uuid, p_template_version text, p_terms_version int, p_fields jsonb,
  p_body text, p_sha text, p_pdf_path text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id   uuid;
  v_days int;
begin
  update public.contracts set status = 'superseded'
   where client_id = p_client_id and status <> 'superseded';
  insert into public.contracts (client_id, source, template_version, terms_version, fields, body, body_sha256,
                                status, issued_at, unsigned_pdf_path)
  values (p_client_id, 'issued', p_template_version, p_terms_version, p_fields, p_body, p_sha,
          'issued', clock_timestamp(), p_pdf_path)
  returning id into v_id;

  select balance_due_days into v_days from public.contract_terms where version = p_terms_version;
  if v_days is not null then
    update public.clients set balance_days = v_days where id = p_client_id;
    update public.payments p
       set due_date = public.balance_due_on(c.wedding_date, v_days, p.due_date,
                                            (now() at time zone 'America/Los_Angeles')::date)
      from public.clients c
     where c.id = p_client_id and p.client_id = c.id and c.wedding_date is not null
       and p.kind = 'balance' and p.paid_on is null;
  end if;
  return v_id;
end;
$$;
