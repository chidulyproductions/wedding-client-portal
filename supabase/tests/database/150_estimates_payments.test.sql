begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'cy@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'quoted'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'quoted');
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy');
insert into public.estimates (id, client_id, label, total, deposit, sort) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1', 'Basic', 2000, 1000, 1),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000c1', 'Pro', 5000, 2500, 2),
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000c2', 'Pro', 5000, 2500, 1);
insert into public.payments (client_id, kind, label, amount, due_date) values
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 2500, '2027-01-10'),
  ('00000000-0000-0000-0000-0000000000c2', 'deposit', 'Deposit', 2500, '2027-01-10');

select throws_ok($$ insert into public.payments (client_id, kind, label) values ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'x') $$,
  '23514', null, 'only a balance line may leave the amount blank');
select throws_ok($$ insert into public.payments (client_id, kind, label, amount, wave_url) values ('00000000-0000-0000-0000-0000000000c1', 'extra', 'x', 1, 'javascript:alert(1)') $$,
  '23514', null, 'wave links must be https');

-- Ana, member of c1
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 2, 'member reads only own estimates');
select is((select count(*)::int from public.payments), 1, 'member reads only own payments');
select throws_ok($$ insert into public.estimates (client_id, label, total, deposit) values ('00000000-0000-0000-0000-0000000000c1', 'Free', 0, 0) $$,
  '42501', null, 'member cannot add estimates');
select is_empty($$ update public.payments set paid_on = now() returning id $$, 'member cannot mark paid');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e3') $$,
  '42501', null, 'cannot choose another wedding''s estimate');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, 'member chooses own estimate');
select is((select chosen_estimate_id from public.my_weddings()), '00000000-0000-0000-0000-0000000000e2'::uuid, 'pick recorded');
select is((select chosen_by from public.my_weddings()), 'Ana', 'pick records who');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'first notice claim returns the pick');
select is((select label from public.estimates where id = '00000000-0000-0000-0000-0000000000e2'), 'Pro', 'label readable');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'second claim returns nothing');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, 'choosing the same package again is fine');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'same pick again sends no new notice');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c2')), 0, 'no claim on another wedding');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e1') $$, 'member can change the pick while quoted');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'a changed pick can be claimed again');
reset role;

update public.clients set stage = 'booked' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$,
  '42501', null, 'no change once booked');
reset role;

-- Closed: the couple loses estimates, payments, the pick and the notice.
update public.clients set stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 0, 'closed: no estimates');
select is((select count(*)::int from public.payments), 0, 'closed: no payments');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, '42501', null, 'closed: cannot choose');
select is((select count(*)::int from public.claim_pick_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'closed: no notice');
reset role;
select ok(not public.key_is_open('ana---ben-2027-06-05'), 'closing never reopens the legacy link');
update public.clients set stage = 'booked' where id = '00000000-0000-0000-0000-0000000000c1';

-- The pick must be this wedding's own estimate, even set by hand.
select throws_ok($$ update public.clients set chosen_estimate_id = '00000000-0000-0000-0000-0000000000e3' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23503', null, 'cannot point a wedding at another wedding''s estimate');
-- One balance line per wedding.
insert into public.payments (client_id, kind, label) values ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance');
select throws_ok($$ insert into public.payments (client_id, kind, label) values ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance 2') $$,
  '23505', null, 'only one balance line per wedding');
-- Deleting the chosen estimate clears only the pick, not the wedding.
delete from public.estimates where id = (select chosen_estimate_id from public.clients where id = '00000000-0000-0000-0000-0000000000c1');
select is((select chosen_estimate_id from public.clients where id = '00000000-0000-0000-0000-0000000000c1'), null, 'deleted estimate clears the pick');
select is((select client_key from public.clients where id = '00000000-0000-0000-0000-0000000000c1'), 'ana---ben-2027-06-05', 'and nothing else');

update public.clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 0, 'switched-off wedding: nothing readable');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select count(*) from public.estimates $$, '42501', null, 'anon cannot read estimates');
select throws_ok($$ select count(*) from public.payments $$, '42501', null, 'anon cannot read payments');
select throws_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e2') $$, '42501', null, 'anon cannot choose');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.estimates), 2, 'admin reads all estimates (3, less the one deleted above)');
select lives_ok($$ update public.payments set paid_on = '2026-12-14' where client_id = '00000000-0000-0000-0000-0000000000c2' $$, 'admin marks paid');
reset role;

select * from finish();
rollback;
