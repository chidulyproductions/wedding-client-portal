-- Contract v3 (Chris, 2026-12-22): two new saved terms, and a balance due 30 days
-- before the event on new contracts while weddings booked earlier keep 7.
begin;
select no_plan();

insert into public.clients (id, name, wedding_date, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2057-06-05', 'ana@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2057-07-10', 'cy@test.invalid');
select is((select balance_days from clients where id = '00000000-0000-0000-0000-0000000000c1'), 30, 'a new wedding has 30 days');
select throws_ok($$ update public.clients set balance_days = 0 where id = '00000000-0000-0000-0000-0000000000c1' $$, '23514', null, 'balance days must be more than 0');

-- Terms: the new columns save, reject zero, and may be empty on a v2 row.
select throws_ok($$ insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days, cancel_full_days,
  cancel_mid_pct, balance_due_days, refund_due_days, reschedule_months, force_majeure_months, artist_name)
  values (2, 30, 60, 7, 90, 50, 0, 60, 12, 12, 'Chris D.') $$, '23514', null, 'balance term must be more than 0');
select throws_ok($$ insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days, cancel_full_days,
  cancel_mid_pct, balance_due_days, refund_due_days, reschedule_months, force_majeure_months, artist_name)
  values (2, 30, 60, 7, 90, 50, 30, 0, 12, 12, 'Chris D.') $$, '23514', null, 'refund term must be more than 0');
insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days, cancel_full_days,
  cancel_mid_pct, reschedule_months, force_majeure_months, artist_name) values (2, 30, 60, 14, 31, 50, 12, 3, 'Old terms');
insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days, cancel_full_days,
  cancel_mid_pct, balance_due_days, refund_due_days, reschedule_months, force_majeure_months, artist_name)
  values (2, 30, 60, 7, 90, 50, 30, 60, 12, 12, 'New terms');

select throws_ok($$ update public.contract_terms set balance_due_days = 400 where artist_name = 'New terms' $$, '23514', null, 'at most 365 days, like the wedding column');

-- Two weddings from before v3.
update public.clients set balance_days = 7;
insert into public.payments (client_id, kind, label, amount, due_date, paid_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1000, '2027-01-01', null),
  ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', null, '2057-05-29', null),
  ('00000000-0000-0000-0000-0000000000c2', 'balance', 'Balance', 500, '2057-07-03', '2027-02-01');

-- Re-dating uses the wedding's own number.
update public.clients set wedding_date = '2057-06-12' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'balance'), '2057-06-05'::date, 'an earlier booking still moves to 7 days before');

-- A contract on terms without the number changes nothing.
select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v2',
  (select version from contract_terms where artist_name = 'Old terms'), '{}'::jsonb, 'b', 's', 'p');
select is((select balance_days from clients where id = '00000000-0000-0000-0000-0000000000c1'), 7, 'a v2 contract leaves the wedding at 7');

-- Issuing v3 moves the wedding, and its unpaid balance, to the contract's number.
select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v3',
  (select version from contract_terms where artist_name = 'New terms'), '{}'::jsonb, 'b2', 's2', 'p2');
select is((select balance_days from clients where id = '00000000-0000-0000-0000-0000000000c1'), 30, 'v3 moves the wedding to 30');
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'balance'), '2057-05-13'::date, 'the unpaid balance follows');
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'deposit'), '2027-01-01'::date, 'the deposit does not');
select is((select balance_days from clients where id = '00000000-0000-0000-0000-0000000000c2'), 7, 'another wedding is not touched');
select is((select count(*)::int from contracts where client_id = '00000000-0000-0000-0000-0000000000c1' and status = 'issued'), 1, 'one live contract');

select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c2', 'wedding-2026-v3',
  (select version from contract_terms where artist_name = 'New terms'), '{}'::jsonb, 'b3', 's3', 'p3');
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c2'), '2057-07-03'::date, 'a paid balance keeps its date');

update public.clients set wedding_date = '2057-08-14' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'balance'), '2057-07-15'::date, 're-dating a v3 wedding uses 30');

-- Close to the wedding there is no day 30 days before: never a due date in the past.
select is(public.balance_due_on('2057-06-20', 30, null, '2057-06-01'), '2057-06-01'::date, 'booked inside 30 days: due today');
select is(public.balance_due_on('2057-06-20', 30, '2057-04-01', '2057-06-01'), '2057-06-01'::date, 'moved closer: due today');
select is(public.balance_due_on('2057-06-20', 30, '2057-05-21', '2057-06-01'), '2057-05-21'::date, 'an overdue balance stays overdue');
select is(public.balance_due_on('2057-06-20', 30, '2057-07-20', '2057-06-01'), '2057-06-01'::date, 'a date after the wedding is replaced');
select is(public.balance_due_on('2057-06-20', 30, '2057-01-01', '2057-02-01'), '2057-05-21'::date, 'plenty of time: 30 days before');
select is(public.balance_due_on('2057-01-20', 30, null, '2057-06-01'), '2057-01-20'::date, 'a past wedding: never later than the day itself');

set local role authenticated;
select throws_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'v', 1, '{}'::jsonb, 'b', 's', 'p') $$, '42501', null, 'still service-role only');
reset role;

select * from finish();
rollback;
