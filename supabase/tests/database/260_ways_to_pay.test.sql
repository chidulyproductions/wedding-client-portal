-- Ways to pay (docs/designs/next-steps-and-ways-to-pay.md).
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'planner@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'cy@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage, balance_days) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2057-06-05', 'ana@test.invalid', true, 'quoted', 30),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2057-06-05', 'cy@test.invalid', true, 'quoted', 30);
insert into public.client_members (client_id, email, display_name, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana', 'couple'),
  ('00000000-0000-0000-0000-0000000000c1', 'planner@test.invalid', 'Pat', 'planner'),
  ('00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy', 'couple');

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
create function pg_temp.as_user(p_sub text, p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_sub, 'email', p_email, 'role', 'authenticated')::text, true) $$;
create function pg_temp.ways(p_wedding text) returns bigint language sql as $$
  select count(*) from public.ways_to_pay(('00000000-0000-0000-0000-0000000000' || p_wedding)::uuid) $$;

set local role authenticated;
select pg_temp.as_user('a1', 'chris@test.invalid');

-- ── Chris enters them ──
insert into public.payment_methods (name, send_to, link, sort) values
  ('Second', '@second', 'https://example.com/second', 2), ('First', 'first@example.com', null, 1);
select throws_ok($$ insert into public.payment_methods (name, send_to, link) values ('Bad', 'x', 'javascript:alert(1)') $$, '23514', null, 'a link must be https');
select throws_ok($$ insert into public.payment_methods (name, send_to) values (' ', 'x') $$, '23514', null, 'a name is needed');
select throws_ok($$ insert into public.payment_methods (name, send_to) values ('Zed', ' ') $$, '23514', null, 'where to send it is needed');
select throws_ok($$ insert into public.payment_methods (name, send_to) values ('first ', 'x') $$, '23505', null, 'no two with the same name');

-- ── Nothing until the invoice is made in the portal ──
insert into ids select 'pro', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, jsonb_build_object(
  'label', 'Pro', 'items', '[{"name":"DJ Set","description":"","qty":1,"unitPrice":1000}]'::jsonb, 'discounts', '[]'::jsonb, 'deposit', 500,
  'issued_on', '2056-12-01', 'expires_on', '2056-12-31', 'subhead', null, 'memo', null), null)).id;
select public.publish_portal_estimate((select id from ids where k = 'pro'), true);
select pg_temp.as_user('b1', 'ana@test.invalid');
select is(pg_temp.ways('c1'), 0::bigint, 'an estimate shows no ways to pay');
select pg_temp.as_user('a1', 'chris@test.invalid');
select public.make_portal_invoice((select id from ids where k = 'pro'));

-- ── Who can read them ──
select is(pg_temp.ways('c1'), 2::bigint, 'Chris sees them in the preview');
select pg_temp.as_user('b1', 'ana@test.invalid');
select results_eq($$ select name, send_to from public.ways_to_pay('00000000-0000-0000-0000-0000000000c1') $$,
  $$ values ('First', 'first@example.com'), ('Second', '@second') $$, 'the couple sees them, in Chris''s order');
select is((select count(*) from public.payment_methods), 0::bigint, 'the table itself is Chris''s alone');
select throws_ok($$ insert into public.payment_methods (name, send_to) values ('Mine', '@mine') $$, '42501', null, 'a couple can''t add one');
update public.payment_methods set send_to = '@mine';
delete from public.payment_methods;
select pg_temp.as_user('b2', 'planner@test.invalid');
select is(pg_temp.ways('c1'), 2::bigint, 'their planner sees them');
select pg_temp.as_user('b3', 'cy@test.invalid');
select is(pg_temp.ways('c1'), 0::bigint, 'another couple can''t ask for this wedding');
select is(pg_temp.ways('c2'), 0::bigint, 'and sees none for their own, which has no portal invoice');
select pg_temp.as_user('a1', 'chris@test.invalid');
select results_eq($$ select send_to from public.payment_methods order by sort $$, $$ values ('first@example.com'), ('@second') $$,
  'a couple''s edit and delete changed nothing');

-- ── A removed person, a switched-off portal and a closed wedding ──
update public.client_members set removed_at = now() where email = 'planner@test.invalid';
select pg_temp.as_user('b2', 'planner@test.invalid');
select is(pg_temp.ways('c1'), 0::bigint, 'a removed planner sees none');
select pg_temp.as_user('a1', 'chris@test.invalid');
update public.clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.as_user('b1', 'ana@test.invalid');
select is(pg_temp.ways('c1'), 0::bigint, 'none while the portal is off');
select pg_temp.as_user('a1', 'chris@test.invalid');
update public.clients set portal_on = true, stage = 'closed' where id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.as_user('b1', 'ana@test.invalid');
select is(pg_temp.ways('c1'), 0::bigint, 'none once the wedding is closed');

-- ── Signed out ──
reset role;
set local role anon;
select throws_ok($$ select * from public.ways_to_pay('00000000-0000-0000-0000-0000000000c1') $$, '42501', null, 'signed-out visitors are refused');
select throws_ok($$ select * from public.payment_methods $$, '42501', null, 'and can''t read the table');

reset role;
select * from finish();
rollback;
