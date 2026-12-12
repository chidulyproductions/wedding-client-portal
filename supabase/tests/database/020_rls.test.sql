begin;
select no_plan();

-- Keep test writes from reaching the live notify-dj function. The audit
-- trigger stays on so its permissions are tested too.
alter table public.wedding_selections disable trigger notify_dj_trigger;

-- Fixtures (fake people only). Membership needs a confirmed auth.users row.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'cy@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'rando@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di',  '2027-07-10', 'cy@test.invalid',  true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid',  false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy');
insert into public.wedding_selections (client_key, section_id, spotify_url) values
  ('ana---ben-2027-06-05', 'first-dance', 'https://open.spotify.com/track/a'),
  ('cy---di-2027-07-10',   'first-dance', 'https://open.spotify.com/track/c'),
  ('ed---flo-2027-08-14',  'first-dance', 'https://open.spotify.com/track/e');
insert into public.spotify_tokens (access_token, refresh_token, expires_at) values ('t', 'r', now());

-- Couple A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*) from wedding_selections where client_key = 'ana---ben-2027-06-05')::int, 1, 'A reads own');
select is((select count(*) from wedding_selections where client_key = 'cy---di-2027-07-10')::int, 0, 'A cannot read B');
select lives_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ana---ben-2027-06-05', 'cake-cutting', 'https://open.spotify.com/track/x') $$, 'A writes own');
select throws_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('cy---di-2027-07-10', 'cake-cutting', 'https://open.spotify.com/track/x') $$, '42501', null, 'A cannot write B');
update wedding_selections set notes = 'hacked' where client_key = 'cy---di-2027-07-10';
delete from wedding_selections where client_key = 'cy---di-2027-07-10';
select is((select count(*) from clients)::int, 0, 'A cannot read clients table directly');
update clients set locked = true;
update clients set client_key = 'ed---flo-2027-08-14';
select is((select count(*) from client_members)::int, 0, 'A cannot read member list');
select throws_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c2', 'ana@test.invalid', 'Ana') $$, '42501', null, 'A cannot add herself to B');
select throws_ok($$ insert into clients (name, wedding_date, email) values ('X & Y', '2027-01-01', 'x@test.invalid') $$,
  '42501', null, 'A cannot insert clients');
-- A reaches the legacy wedding like anyone else (old links keep working)
select is((select count(*) from wedding_selections where client_key = 'ed---flo-2027-08-14')::int, 1, 'legacy rows open to signed-in too');
select throws_ok($$ select * from spotify_tokens $$, '42501', null, 'authenticated cannot read spotify_tokens');
reset role;
select is((select count(*) from wedding_selections where client_key = 'cy---di-2027-07-10')::int, 1, 'B row not deleted by A');
select is((select notes from wedding_selections where client_key = 'cy---di-2027-07-10'), null, 'B row untouched by A update');
select is((select count(*) from clients where locked)::int, 0, 'A could not lock weddings');
select is((select count(*) from clients where client_key = 'ed---flo-2027-08-14')::int, 1, 'A could not rewrite client keys');

-- Signed-in stranger: member of nothing
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b3","email":"rando@test.invalid","role":"authenticated"}', true);
select is((select count(*) from wedding_selections where client_key = 'ana---ben-2027-06-05')::int, 0, 'stranger cannot read on wedding');
select throws_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ana---ben-2027-06-05', 'bouquet-toss', 'https://open.spotify.com/track/y') $$, '42501', null, 'stranger cannot write on wedding');
select lives_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ed---flo-2027-08-14', 'bouquet-toss', 'https://open.spotify.com/track/y') $$, 'stranger writes legacy wedding like before');
reset role;

-- Anonymous
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from wedding_selections where client_key in ('ana---ben-2027-06-05','cy---di-2027-07-10'))::int, 0, 'anon cannot read on weddings');
select is((select count(*) from wedding_selections where client_key = 'ed---flo-2027-08-14')::int, 2, 'anon reads off wedding (legacy)');
select lives_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ed---flo-2027-08-14', 'cake-cutting', 'https://open.spotify.com/track/y') $$, 'anon writes off wedding');
select lives_ok($$ update wedding_selections set notes = 'legacy edit' where client_key = 'ed---flo-2027-08-14' and section_id = 'cake-cutting' $$, 'anon updates off wedding');
select throws_ok($$ insert into wedding_selections (client_key, section_id, spotify_url)
  values ('ana---ben-2027-06-05', 'bouquet-toss', 'https://open.spotify.com/track/y') $$, '42501', null, 'anon cannot write on wedding');
select is((select count(*) from clients)::int, 0, 'anon cannot read clients');
select is((select count(*) from client_members)::int, 0, 'anon cannot read members');
select throws_ok($$ select * from spotify_tokens $$, '42501', null, 'anon cannot read spotify_tokens');
reset role;
select is((select notes from wedding_selections where client_key = 'ed---flo-2027-08-14' and section_id = 'cake-cutting'), 'legacy edit', 'anon legacy update stuck');

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select is((select count(*) from clients)::int, 3, 'admin reads all clients');
select is((select count(*) from wedding_selections)::int, 6, 'admin reads all selections');
select lives_ok($$ update clients set venue = 'Barn' where id = '00000000-0000-0000-0000-0000000000c1' $$, 'admin edits clients');
select lives_ok($$ insert into client_members (client_id, email, display_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben') $$, 'admin adds members');
-- client_key can only come from name + date, even for admins
update clients set client_key = 'bogus' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select client_key from clients where id = '00000000-0000-0000-0000-0000000000c1'),
  'ana---ben-2027-06-05', 'client_key re-derived on any update');
select throws_ok($$ select * from spotify_tokens $$, '42501', null, 'admin session cannot read spotify_tokens either');
reset role;

alter table public.wedding_selections enable trigger notify_dj_trigger;
select * from finish();
rollback;
