begin;
select no_plan();

-- Fixtures (fake people only; never real clients)
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ben@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'unconf@test.invalid', null);
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');

insert into public.clients (id, name, wedding_date, email, portal_on)
values ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
       ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  false);

insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben');

-- client_key is derived exactly like the brochure's getClientKey
select is(derive_client_key('Ana & Ben', '2027-06-05'), 'ana---ben-2027-06-05', 'key rule matches JS');
select is(derive_client_key('Zoë O''Neil', '2027-01-02'), 'zo--o-neil-2027-01-02', 'non-ascii and quotes become dashes');
select is((select client_key from clients where id = '00000000-0000-0000-0000-0000000000c1'),
          'ana---ben-2027-06-05', 'trigger fills client_key on insert');
update clients set name = 'Ana & Benji' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select client_key from clients where id = '00000000-0000-0000-0000-0000000000c1'),
          'ana---benji-2027-06-05', 'trigger updates client_key on rename');
update clients set name = 'Ana & Ben' where id = '00000000-0000-0000-0000-0000000000c1';

-- Matches JS output exactly (computed with node). Emoji is two UTF-16 units -> two dashes
select is(derive_client_key('Ana 💍 Ben', '2027-06-05'), 'ana----ben-2027-06-05', 'emoji becomes two dashes like JS');
select is(derive_client_key('', '2027-06-05'), 'default-2027-06-05', 'empty name falls back to default like JS');
select is(derive_client_key('   ', '2027-06-05'), '----2027-06-05', 'whitespace name is not default, like JS');
select is(derive_client_key(null, null), 'default-nodate', 'nulls fall back');

-- Emails are stored lowercased
select throws_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'Mixed@Test.invalid', 'X') $$,
  '23514', null, 'uppercase email rejected');

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select ok(is_admin(), 'chris is admin');
reset role;

-- Member of a switched-on wedding
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"Ben@Test.invalid","role":"authenticated"}', true);
select ok(not is_admin(), 'ben is not admin');
select ok(is_member('ana---ben-2027-06-05'), 'ben is a member (email case-insensitive)');
select is((select count(*) from my_weddings())::int, 1, 'ben sees one wedding');
select is((select client_key from my_weddings()), 'ana---ben-2027-06-05', 'and it is his');
reset role;

-- Unconfirmed email never counts as membership (signup is open)
insert into public.client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'unconf@test.invalid', 'Unconf');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"unconf@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'unconfirmed email: not a member');
select ok(not is_member_of_client('00000000-0000-0000-0000-0000000000c1'), 'unconfirmed email: not member of client');
select is((select count(*) from my_weddings())::int, 0, 'unconfirmed email: no weddings');
reset role;
-- A confirmed user whose claim email differs from their auth.users email is not a member
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'claim email must match the user row');
reset role;

-- Switching off removes membership
update clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ben@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'off wedding: not a member');
reset role;
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c1';

-- Removed member and deleted wedding
update client_members set removed_at = now() where email = 'ben@test.invalid';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ben@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'removed member locked out');
reset role;
update clients set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","email":"ana@test.invalid","role":"authenticated"}', true);
select ok(not is_member('ana---ben-2027-06-05'), 'deleted wedding locks out remaining members');
reset role;
update clients set deleted_at = null where id = '00000000-0000-0000-0000-0000000000c1';

-- R5: a switched-on wedding stays closed to legacy access even when archived
update clients set deleted_at = now() where id = '00000000-0000-0000-0000-0000000000c1';
select ok(not key_is_open('ana---ben-2027-06-05'), 'on + archived wedding stays closed to legacy access');
update clients set deleted_at = null where id = '00000000-0000-0000-0000-0000000000c1';

-- Legacy helpers
select ok(not key_is_open('ana---ben-2027-06-05'), 'on wedding is not open');
select ok(key_is_open('cy---di-2027-07-10'), 'off wedding is open');
select ok(key_is_open('some-old-link-nodate'), 'unknown key is open (old links keep working)');
select ok(key_is_legacy_client('cy---di-2027-07-10'), 'off wedding is a legacy client');
select ok(not key_is_legacy_client('some-old-link-nodate'), 'unknown key is not a legacy client');

-- Anonymous callers
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from my_weddings())::int, 0, 'anon has no weddings');
select is((select portal_on from wedding_status('ana---ben-2027-06-05')), true, 'anon can read on/off');
select is((select portal_on from wedding_status('nobody-nodate')), false, 'unknown key reads as off');
select is(keepalive(), 1, 'keepalive works for anon');
select throws_ok('select * from public.admins', '42501', null, 'anon cannot read admins');
reset role;

select * from finish();
rollback;
