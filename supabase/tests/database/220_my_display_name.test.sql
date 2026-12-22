-- "Welcome <name>" on Home: a member reads their own name on their own wedding only.
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000d1', 'pat@test.invalid', now());
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false, 'booked');
insert into public.client_members (client_id, email, display_name, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana', 'couple'),
  ('00000000-0000-0000-0000-0000000000c1', 'pat@test.invalid', 'Pat', 'planner'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy', 'couple'),
  ('00000000-0000-0000-0000-0000000000c3', 'pat@test.invalid', 'Pat Off', 'planner');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"pat@test.invalid","role":"authenticated"}', true);
select is(public.my_display_name('00000000-0000-0000-0000-0000000000c1'), 'Pat', 'a planner gets their own name, not the couple''s');
select is(public.my_display_name('00000000-0000-0000-0000-0000000000c2'), null::text, 'nothing for a wedding they are not on');
select is(public.my_display_name('00000000-0000-0000-0000-0000000000c3'), null::text, 'nothing while the portal is off');
select throws_ok($$ select public.member_display_name('00000000-0000-0000-0000-0000000000c1') $$, '42501', null, 'the inner function stays internal');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is(public.my_display_name('00000000-0000-0000-0000-0000000000c1'), 'Ana', 'a couple member gets their own name');

reset role;
update public.client_members set removed_at = now() where email = 'ana@test.invalid';
set local role authenticated;
select is(public.my_display_name('00000000-0000-0000-0000-0000000000c1'), null::text, 'nothing once removed');

set local role anon;
select throws_ok($$ select public.my_display_name('00000000-0000-0000-0000-0000000000c1') $$, '42501', null, 'signed-out visitors cannot call it');

select * from finish();
rollback;
