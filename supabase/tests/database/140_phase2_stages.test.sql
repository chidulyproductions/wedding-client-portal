begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

select has_column('public', 'clients', 'stage', 'clients.stage exists');
select is((select stage from public.clients where id = '00000000-0000-0000-0000-0000000000c1'),
  'quoted', 'new weddings start quoted');
select throws_ok($$ update public.clients set stage = 'maybe' where id = '00000000-0000-0000-0000-0000000000c1' $$,
  '23514', null, 'stage only takes the three values');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select stage from public.my_weddings()), 'quoted', 'my_weddings returns the stage');
select is((select count(*)::int from public.my_weddings() where chosen_estimate_id is null), 1, 'my_weddings returns the pick columns');
reset role;

update public.clients set stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.my_weddings()), 0, 'a closed wedding is not listed');
select ok(not public.is_member('ana---ben-2027-06-05'), 'closed: not a member by key');
select ok(not public.is_member_of_client('00000000-0000-0000-0000-0000000000c1'), 'closed: not a member by id');
reset role;

select * from finish();
rollback;
