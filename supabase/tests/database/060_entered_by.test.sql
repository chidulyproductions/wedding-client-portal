begin;
select no_plan();

-- Keep test writes from reaching the live notify-dj function.
alter table public.wedding_selections disable trigger notify_dj_trigger;

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid', false);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

-- Admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
insert into wedding_selections (client_key, section_id, spotify_url, entered_by)
  values ('ana---ben-2027-06-05', 'first-dance', 'https://open.spotify.com/track/a', 'client');
reset role;
select is((select entered_by from wedding_selections where section_id = 'first-dance'), 'admin', 'admin write is labelled admin');

-- Couple member (authenticated, not an admin)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
insert into wedding_selections (client_key, section_id, spotify_url, entered_by)
  values ('ana---ben-2027-06-05', 'cake-cutting', 'https://open.spotify.com/track/b', 'admin');
reset role;
select is((select entered_by from wedding_selections where section_id = 'cake-cutting'), 'client', 'member write is labelled client');

-- Anonymous on a switched-off wedding
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into wedding_selections (client_key, section_id, spotify_url, entered_by)
  values ('ed---flo-2027-08-14', 'first-dance', 'https://open.spotify.com/track/c', 'admin');
reset role;
select is((select entered_by from wedding_selections where client_key = 'ed---flo-2027-08-14'), 'client', 'anon write is labelled client');

-- UPDATE path: the label follows whoever made the latest change, whatever they send.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
update wedding_selections set spotify_url = 'https://open.spotify.com/track/d', entered_by = 'admin'
 where client_key = 'ana---ben-2027-06-05' and section_id = 'first-dance';
reset role;
select is((select entered_by from wedding_selections where section_id = 'first-dance' and client_key = 'ana---ben-2027-06-05'), 'client', 'member update is labelled client');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
update wedding_selections set spotify_url = 'https://open.spotify.com/track/e', entered_by = 'client'
 where client_key = 'ana---ben-2027-06-05' and section_id = 'first-dance';
reset role;
select is((select entered_by from wedding_selections where section_id = 'first-dance' and client_key = 'ana---ben-2027-06-05'), 'admin', 'admin update is labelled admin');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
update wedding_selections set spotify_url = 'https://open.spotify.com/track/f', entered_by = 'admin'
 where client_key = 'ed---flo-2027-08-14';
reset role;
select is((select entered_by from wedding_selections where client_key = 'ed---flo-2027-08-14'), 'client', 'anon update is labelled client');
select is((select spotify_url from wedding_selections where client_key = 'ed---flo-2027-08-14'), 'https://open.spotify.com/track/f', 'anon update actually landed');

select * from finish();
rollback;
