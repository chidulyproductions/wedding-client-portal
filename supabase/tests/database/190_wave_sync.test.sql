begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'booked');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

-- ── Shape ──
select has_column('public', 'estimates', 'items', 'estimates.items');
select col_has_default('public', 'estimates', 'items', 'items have a default (checked below: an empty list)');
select col_not_null('public', 'estimates', 'discounts', 'discounts never null');
select has_column('public', 'payments', 'wave_id', 'payments.wave_id');

insert into public.estimates (id, client_id, label, total, deposit, items, discounts, wave_id, wave_kind, wave_number) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Your package', 3000, 1500,
   '[{"name":"PA Speaker","description":"","qty":2,"unitPrice":250}]', '[{"name":"bonus","amount":100}]', 'inv-1', 'invoice', '270101');
-- Rows Chris types have no Wave id; any number of them is fine.
insert into public.estimates (client_id, label, total, deposit) values
  ('00000000-0000-0000-0000-0000000000c1', 'Basic', 1000, 500),
  ('00000000-0000-0000-0000-0000000000c1', 'Pro', 2000, 1000);
select is((select items from public.estimates where label = 'Basic'), '[]'::jsonb, 'a typed estimate has no items');

select throws_ok($$ insert into public.estimates (client_id, label, total, deposit, items) values ('00000000-0000-0000-0000-0000000000c1', 'x', 1, 0, '{"a":1}') $$,
  '23514', null, 'items must be a list');
select throws_ok($$ insert into public.estimates (client_id, label, total, deposit, discounts) values ('00000000-0000-0000-0000-0000000000c1', 'x', 1, 0, '"x"') $$,
  '23514', null, 'discounts must be a list');
select throws_ok($$ insert into public.estimates (client_id, label, total, deposit, wave_kind) values ('00000000-0000-0000-0000-0000000000c1', 'x', 1, 0, 'bill') $$,
  '23514', null, 'wave_kind is invoice or estimate');
select throws_ok($$ insert into public.estimates (client_id, label, total, deposit, wave_id) values ('00000000-0000-0000-0000-0000000000c1', 'x', 1, 0, 'inv-1') $$,
  '23505', null, 'one estimate per Wave document per wedding');
select lives_ok($$ insert into public.estimates (client_id, label, total, deposit, wave_id) values ('00000000-0000-0000-0000-0000000000c2', 'x', 1, 0, 'inv-1') $$,
  'the same Wave id on another wedding is a separate row');

insert into public.payments (client_id, kind, label, amount, wave_id) values
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1500, 'inv-1#deposit');
select throws_ok($$ insert into public.payments (client_id, kind, label, amount, wave_id) values ('00000000-0000-0000-0000-0000000000c1', 'extra', 'x', 1, 'inv-1#deposit') $$,
  '23505', null, 'one payment line per Wave id per wedding');
insert into public.payments (client_id, kind, label, wave_id) values
  ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', 'inv-1#balance');
select throws_ok($$ insert into public.payments (client_id, kind, label, wave_id) values ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', 'inv-2#balance') $$,
  '23505', null, 'still one balance line per wedding, whatever its Wave id');
select lives_ok($$ insert into public.payments (client_id, kind, label, amount) values
  ('00000000-0000-0000-0000-0000000000c1', 'extra', 'a', 1), ('00000000-0000-0000-0000-0000000000c1', 'extra', 'b', 1) $$,
  'typed lines need no Wave id');

-- ── Access: the couple reads the line items, writes nothing ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select items->0->>'name' from public.estimates where label = 'Your package'), 'PA Speaker', 'the couple reads their line items');
select is((select count(*)::int from public.estimates where wave_id = 'inv-1'), 1, 'and only their own wedding''s');
update public.estimates set items = '[]' where label = 'Your package';
update public.payments set wave_id = 'x' where label = 'Deposit';
reset role;
select is((select jsonb_array_length(items) from public.estimates where label = 'Your package'), 1, 'a couple cannot change items');
select is((select wave_id from public.payments where label = 'Deposit'), 'inv-1#deposit', 'a couple cannot change a Wave id');

set local role anon;
select throws_ok($$ select items from public.estimates $$, '42501', null, 'anon reads nothing');
reset role;

select * from finish();
rollback;
