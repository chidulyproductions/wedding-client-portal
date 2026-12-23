-- Payment records: one private row per payment or refund (docs/designs/payment-records.md).
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2057-06-05', 'ana@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2057-07-10', 'cy@test.invalid', true, 'booked');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

-- ── Lines Chris types: the admin's own writes keep the record in step ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
insert into public.payments (id, client_id, kind, label, amount) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1500);
select is((select count(*)::int from public.payment_records), 0, 'an unpaid line has no record');

update public.payments set paid_on = '2056-12-31', note = 'Zelle' where id = '00000000-0000-0000-0000-0000000000d1';
select results_eq($$ select source, source_id, line_id, received_on, amount, note from public.payment_records $$,
  $$ values ('manual', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1'::uuid, '2056-12-31'::date, 1500.00, 'Zelle') $$,
  'marking a typed line paid records it');

update public.payments set amount = 1600, paid_on = '2057-01-02' where id = '00000000-0000-0000-0000-0000000000d1';
select results_eq($$ select received_on, amount from public.payment_records where voided_at is null $$,
  $$ values ('2057-01-02'::date, 1600.00) $$, 'editing a paid line corrects its record');
select is((select count(*)::int from public.payment_records), 1, 'and adds no second one');
update public.payments set label = 'Deposit 1', sort = 4 where id = '00000000-0000-0000-0000-0000000000d1';
select is((select count(*)::int from public.payment_records), 1, 'renaming it changes nothing');

update public.payments set paid_on = null where id = '00000000-0000-0000-0000-0000000000d1';
select is((select void_reason from public.payment_records where voided_at is not null), 'marked unpaid', 'marking it unpaid crosses the record out');
select is((select count(*)::int from public.payment_records where voided_at is null), 0, 'and none is active');

update public.payments set paid_on = '2057-01-03' where id = '00000000-0000-0000-0000-0000000000d1';
select is((select count(*)::int from public.payment_records), 2, 'paid again: a new record beside the crossed-out one');
select is((select count(*)::int from public.payment_records where voided_at is null), 1, 'with one active');

delete from public.payments where id = '00000000-0000-0000-0000-0000000000d1';
select is((select count(*)::int from public.payment_records where voided_at is null), 0, 'deleting the line crosses its record out');
select is((select void_reason from public.payment_records order by id desc limit 1), 'line deleted', 'with the reason');
select is((select count(*)::int from public.payment_records), 2, 'and keeps the history');

-- Added already paid; nothing to record for $0 or for no amount.
insert into public.payments (client_id, kind, label, amount, paid_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'extra', 'Uplights', 200, '2057-01-04'),
  ('00000000-0000-0000-0000-0000000000c1', 'extra', 'Gift', 0, '2057-01-04'),
  ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', null, '2057-01-04');
select results_eq($$ select amount from public.payment_records where voided_at is null $$, $$ values (200.00) $$,
  'a line added as paid is recorded; $0 and blank amounts are not');

-- ── A Wave line marked paid by hand waits for Wave ──
insert into public.payments (id, client_id, kind, label, amount, paid_on, wave_id) values
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c2', 'deposit', 'Deposit', 1000, '2057-02-01', 'inv-1#deposit');
select is((select count(*)::int from public.payment_records where client_id = '00000000-0000-0000-0000-0000000000c2'), 0, 'no record until Wave shows it');

-- The admin reads records but writes them only through the lines and the pull.
select throws_ok($$ insert into public.payment_records (client_id, source, source_id, received_on, amount)
  values ('00000000-0000-0000-0000-0000000000c1', 'manual', 'x', '2057-01-01', 1) $$, '42501', null, 'no direct insert');
select throws_ok($$ update public.payment_records set amount = 1 $$, '42501', null, 'no direct edit');
select throws_ok($$ delete from public.payment_records $$, '42501', null, 'no direct delete');
select throws_ok($$ select public.sync_wave_records('00000000-0000-0000-0000-0000000000c1', 'inv-1', '[]') $$, '42501', null, 'the pull function is server-only');

-- Cross out by hand: the way out when the same money is recorded from two places.
select throws_ok($$ select public.cross_out_payment_record((select id from public.payment_records where voided_at is null), '  ') $$, '22023', null, 'a reason is needed');
select lives_ok($$ select public.cross_out_payment_record((select id from public.payment_records where voided_at is null), 'also in Wave') $$, 'the admin crosses out a record');
select is((select void_reason from public.payment_records order by id desc limit 1), 'also in Wave', 'with their reason');
select throws_ok($$ select public.cross_out_payment_record((select max(id) from public.payment_records), 'again') $$, 'P0002', null, 'one already crossed out is refused');
update public.payments set label = 'Uplights x4', due_date = '2057-05-01' where label = 'Uplights';
select is((select count(*)::int from public.payment_records where voided_at is null), 0, 'renaming or re-dating the line doesn''t bring it back');
update public.payments set amount = 250 where label = 'Uplights x4';
select is((select amount from public.payment_records where voided_at is null), 250.00, 'a new amount is recorded again');

-- ── The couple and anon see nothing ──
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.payment_records), 0, 'a couple sees no records, even their own');
select throws_ok($$ select public.cross_out_payment_record(1, 'x') $$, '42501', null, 'and can cross nothing out');
select is((select count(*)::int from public.payments) > 0, true, 'while still reading their lines');
reset role;
set local role anon;
select throws_ok($$ select * from public.payment_records $$, '42501', null, 'anon reads nothing');
reset role;

-- ── Pull from Wave ──
set local role service_role;
select lives_ok($$ select public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-1',
  '[{"id":"p1","date":"2056-09-01","amount":1000,"method":"card"},{"id":"p2","date":"2057-02-02","amount":500.5,"method":null}]') $$, 'a pull records each payment');
select public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-1',
  '[{"id":"p1","date":"2056-09-01","amount":1000,"method":"card"},{"id":"p2","date":"2057-02-02","amount":500.5,"method":null}]');
reset role;
select results_eq($$ select source_id, received_on, amount, note from public.payment_records where source = 'wave' order by source_id $$,
  $$ values ('p1', '2056-09-01'::date, 1000.00, 'card'), ('p2', '2057-02-02'::date, 500.50, null) $$, 'pulling twice records once');

select public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-1',
  '[{"id":"p1","date":"2056-09-03","amount":1100,"method":"Venmo"},{"id":"r1","date":"2057-03-01","amount":-300,"method":"card"}]');
select results_eq($$ select source_id, received_on, amount from public.payment_records where source = 'wave' and voided_at is null order by source_id $$,
  $$ values ('p1', '2056-09-03'::date, 1100.00), ('r1', '2057-03-01'::date, -300.00) $$, 'a correction follows Wave, and a refund is a negative row');
select is((select void_reason from public.payment_records where source_id = 'p2'), 'no longer in Wave', 'a payment gone from Wave is crossed out');

-- A payment Wave now shows as something other than paid keeps its record, and says so.
select is(public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-1',
  '[{"id":"p1","held":true},{"id":"new","held":true},{"id":"r1","date":"2057-03-01","amount":-300,"method":"card"}]'), 1, 'one recorded payment is held');
select is((select count(*)::int from public.payment_records where source = 'wave' and voided_at is null), 2, 'it still stands, and an unrecorded one is not added');

-- A slower pull that read Wave earlier must not undo a newer one.
select is(public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-1', '[]', clock_timestamp() - interval '20 seconds'), 0, 'an older reading is ignored');
select is((select count(*)::int from public.payment_records where source = 'wave' and voided_at is null), 2, 'and changes nothing');

-- Another invoice's pull leaves this one alone.
select public.sync_wave_records('00000000-0000-0000-0000-0000000000c2', 'inv-2', '[]');
select is((select count(*)::int from public.payment_records where source = 'wave' and voided_at is null), 2, 'another invoice with no payments removes nothing');

-- Pulled into the wrong wedding first: the records move, they don't double.
select public.sync_wave_records('00000000-0000-0000-0000-0000000000c1', 'inv-1',
  '[{"id":"p1","date":"2056-09-03","amount":1100,"method":"Venmo"},{"id":"r1","date":"2057-03-01","amount":-300,"method":"card"}]');
select is((select array_agg(distinct client_id::text) from public.payment_records where source = 'wave' and voided_at is null),
  array['00000000-0000-0000-0000-0000000000c1'], 'the records follow the invoice to the right wedding');
select is((select count(*)::int from public.payment_records where source = 'wave' and voided_at is null), 2, 'still two');

select throws_ok($$ select public.sync_wave_records('00000000-0000-0000-0000-0000000000c1', 'inv-1', '[{"id":"z","date":"2057-01-01","amount":0}]') $$,
  '23514', null, 'a zero payment is refused');
select throws_ok($$ select public.sync_wave_records('00000000-0000-0000-0000-0000000000c1', 'inv-1', null) $$,
  '22023', null, 'a missing list is refused, never read as "no payments"');
select is((select count(*)::int from public.payment_records where source = 'wave' and voided_at is null), 2, 'and a refused pull changes nothing');

-- ── A typed paid line that a Wave invoice takes over ──
insert into public.payments (id, client_id, kind, label, amount, paid_on) values
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c2', 'extra', 'Typed', 700, '2057-03-01');
update public.payments set wave_id = 'inv-3#deposit' where id = '00000000-0000-0000-0000-0000000000d3';
select is((select void_reason from public.payment_records where source_id = '00000000-0000-0000-0000-0000000000d3'), 'now on a Wave invoice',
  'its typed record is crossed out, so Wave''s own record is the only one');

-- ── Stripe later: a line it settled gets no typed record too ──
insert into public.payments (id, client_id, kind, label, amount) values
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c2', 'extra', 'Card', 800);
insert into public.payment_records (client_id, line_id, source, source_id, received_on, amount) values
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d4', 'stripe', 'pi_1', '2057-03-02', 800);
update public.payments set paid_on = '2057-03-02' where id = '00000000-0000-0000-0000-0000000000d4';
select is((select count(*)::int from public.payment_records where line_id = '00000000-0000-0000-0000-0000000000d4'), 1, 'one record for a Stripe-paid line');
select throws_ok($$ insert into public.payment_records (client_id, source, source_id, received_on, amount)
  values ('00000000-0000-0000-0000-0000000000c1', 'stripe', 'pi_1', '2057-03-02', 800) $$, '23505', null, 'the same payment can''t be recorded twice');

-- ── Deleting a wedding takes its records with it (Chris, 2026-12-22) ──
select lives_ok($$ delete from public.clients where id = '00000000-0000-0000-0000-0000000000c2' $$, 'a wedding with records can be deleted');
select is((select count(*)::int from public.payment_records where client_id = '00000000-0000-0000-0000-0000000000c2'), 0, 'and its records go too');

select * from finish();
rollback;
