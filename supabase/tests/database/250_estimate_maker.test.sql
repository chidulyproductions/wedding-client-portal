-- Estimate and invoice maker (docs/designs/estimate-invoice-maker.md).
begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage, balance_days) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2057-06-05', 'ana@test.invalid', true, 'quoted', 30),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2057-06-05', 'cy@test.invalid', true, 'quoted', 30);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
create function pg_temp.chris() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true) $$;
create function pg_temp.ana() returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true) $$;
create function pg_temp.doc(p_label text, p_items jsonb, p_deposit numeric, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('label', p_label, 'items', p_items, 'discounts', '[]'::jsonb, 'deposit', p_deposit,
    'issued_on', '2056-12-01', 'expires_on', '2056-12-31', 'subhead', null, 'memo', 'Thanks') || p_more $$;
create function pg_temp.items(p numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('name', 'DJ Set', 'description', 'Dancing', 'qty', 1, 'unitPrice', p)) $$;

set local role authenticated;
select pg_temp.chris();

-- ── Saving: the database numbers it and adds it up ──
insert into ids select 'basic', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Basic', '[
  {"name":"PA Speaker","description":"Powered","qty":7,"unitPrice":200},
  {"name":"Delivery","description":"","qty":1.3,"unitPrice":200},
  {"name":"discount","description":"courtesy","qty":1,"unitPrice":-160}]', 750,
  '{"discounts":[{"name":"Early booking","percent":10},{"name":"Friends","amount":50}],"total":1}'), null)).id;
select results_eq($$ select number, kind, total, deposit, revision, published_at from public.estimates where id = (select id from ids where k = 'basic') $$,
  $$ values ('CD-570605-B', 'estimate', 1300.00, 750.00, 1, null::timestamptz) $$,
  'numbered by event date and package, added up by the database, still a draft');
select is((select discounts->0->>'amount' from public.estimates where id = (select id from ids where k = 'basic')), '150.00', 'a % discount is worked out on the subtotal');

insert into ids select 'pro', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', pg_temp.items(4000), 2000), null)).id;
insert into ids select 'custom', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Just the party', pg_temp.items(1000), 500), null)).id;
insert into ids select 'other', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c2', null, pg_temp.doc('Basic', pg_temp.items(900), 450), null)).id;
select results_eq($$ select k, number from ids join public.estimates using (id) order by k $$,
  $$ values ('basic','CD-570605-B'), ('custom','CD-570605'), ('other','CD-570605-B2'), ('pro','CD-570605-P') $$,
  'a typed name has no letter, and a taken number gets a digit');

-- Bad input
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', '[]', 0), null) $$, '%at least one line%', 'no lines');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', pg_temp.items(100), 200), null) $$, '%deposit%', 'a deposit over the total');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', pg_temp.items(-5), 0), null) $$, '%below zero%', 'a total below zero');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', '[{"name":"x","qty":"lots","unitPrice":1}]', 0), null) $$, '%quantity%', 'a quantity that is not a number');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', '[{"name":"x","qty":1.555,"unitPrice":1}]', 0), null) $$, '%quantity%', 'a quantity with three decimals');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', '[{"name":"x","qty":0,"unitPrice":1}]', 0), null) $$, '%quantity%', 'a zero quantity');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', '[{"name":" ","qty":1,"unitPrice":1}]', 0), null) $$, '%name%', 'a line with no name');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', pg_temp.items(100), 50, '{"discounts":[{"name":"x","percent":120}]}'), null) $$, '%discount%', 'a discount over 100%');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Pro', pg_temp.items(100), 50, '{"expires_on":"2056-11-01"}'), null) $$, '%expir%', 'expiring before its own date');

-- Two tabs
select is((public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Premium', pg_temp.items(4200), 2100), 1)).number,
  'CD-570605-P', 'renaming keeps the number');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(1), 0), 1) $$,
  '%changed since%', 'saving over a newer version is refused');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c2', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(1), 0), 2) $$,
  '%not found%', 'a package can''t be saved into another wedding');

-- Direct writes can't break the total or the number
update public.estimates set total = 1 where id = (select id from ids where k = 'pro');
select is((select total from public.estimates where id = (select id from ids where k = 'pro')), 4200.00, 'the total always matches the lines');
select throws_ok($$ update public.estimates set number = 'CD-1' where id = (select id from ids where k = 'pro') $$, null, null, 'the number never changes');
select throws_ok($$ update public.estimates set wave_id = 'w1' where id = (select id from ids where k = 'pro') $$, null, null, 'a portal package can''t also be a Wave one');

-- ── Drafts are invisible to the couple ──
select pg_temp.ana();
select is((select count(*)::int from public.estimates), 0, 'the couple sees no drafts');
select throws_ok(format('select public.choose_estimate(%L)', (select id from ids where k = 'pro')), '42501', null, 'and can''t choose one');
select throws_ok(format('select public.save_portal_estimate(%L, null, %L, null)', '00000000-0000-0000-0000-0000000000c1', pg_temp.doc('Pro', pg_temp.items(1), 0)), '42501', null, 'the couple can''t save');
select throws_ok(format('select public.publish_portal_estimate(%L, true)', (select id from ids where k = 'pro')), '42501', null, 'or show one');
select throws_ok(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'pro')), '42501', null, 'or make an invoice');
select throws_ok(format('select public.unmake_portal_invoice(%L)', (select id from ids where k = 'pro')), '42501', null, 'or undo one');
select is((select count(*)::int from public.price_list_items) + (select count(*)::int from public.package_templates), 0, 'or read the price list');
select throws_ok($$ insert into public.price_list_items (name, unit_price) values ('x', 1) $$, '42501', null, 'or write it');

select pg_temp.chris();
select throws_like(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'pro')), '%Show it to the couple%', 'a draft can''t become the invoice');
select public.publish_portal_estimate(id, true) from ids where k in ('basic', 'pro', 'other');
insert into public.price_list_items (name, unit_price) values ('PA Speaker', 200);
insert into public.package_templates (name, items) values ('Basic', pg_temp.items(10));

select pg_temp.ana();
select is((select count(*)::int from public.estimates), 2, 'shown packages of their own wedding only');
select lives_ok(format('select public.choose_estimate(%L)', (select id from ids where k = 'basic')), 'and they can choose');
select is((select count(*)::int from public.price_list_items), 0, 'the price list stays private');

-- ── Hiding and expiring ──
select pg_temp.chris();
select throws_like(format('select public.publish_portal_estimate(%L, false)', (select id from ids where k = 'basic')), '%chose%', 'the chosen package can''t be hidden');
select lives_ok($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(4200), 2100, '{"issued_on":"2020-01-01","expires_on":"2020-01-31"}'), 2) $$, 'an old date is fine');
select pg_temp.ana();
select throws_like(format('select public.choose_estimate(%L)', (select id from ids where k = 'pro')), '%expired%', 'an expired package can''t be chosen');
select pg_temp.chris();
select throws_like(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'pro')), '%expired%', 'or become the invoice');
select lives_ok($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(4200), 2100), 3) $$, 'Chris extends it');

-- ── Make this the invoice ──
select lives_ok(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'pro')), 'Pro becomes the invoice');
select results_eq($$ select kind, number from public.estimates where id = (select id from ids where k = 'pro') $$, $$ values ('invoice', 'CD-570605-P') $$, 'same number');
select is((select chosen_estimate_id from public.clients where id = '00000000-0000-0000-0000-0000000000c1'), (select id from ids where k = 'pro'), 'and is the chosen package');
select is((select pick_notified_at = chosen_at from public.clients where id = '00000000-0000-0000-0000-0000000000c1'), true, 'Chris''s own pick never emails Chris');
select results_eq($$ select kind, amount, due_date, paid_on, wave_id from public.payments where client_id = '00000000-0000-0000-0000-0000000000c1' order by sort $$,
  $$ values ('deposit', 2100.00, '2056-12-31'::date, null::date, null::text), ('balance', null, '2057-05-06', null, null) $$, 'with a deposit and a balance line');
select lives_ok(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'pro')), 'pressing it twice');
select is((select count(*)::int from public.payments where client_id = '00000000-0000-0000-0000-0000000000c1'), 2, 'adds nothing');
select throws_like(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'basic')), '%already has an invoice%', 'one invoice per wedding');
select throws_like($$ delete from public.estimates where id = (select id from ids where k = 'pro') $$, '%invoice%', 'an invoice can''t be deleted');
select throws_like(format('select public.publish_portal_estimate(%L, false)', (select id from ids where k = 'pro')), '%invoice%', 'or hidden');
select pg_temp.ana();
select throws_like(format('select public.choose_estimate(%L)', (select id from ids where k = 'basic')), '%Ask Chris%', 'the couple can''t switch package after that');
select pg_temp.chris();

-- Edits carry through to the lines
select lives_ok($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(4400), 2200), 4) $$, 'an edit before the deposit');
select is((select amount from public.payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'deposit'), 2200.00, 'moves the unpaid deposit');
update public.payments set paid_on = '2056-12-10' where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'deposit';
select is((select amount from public.payment_records where client_id = '00000000-0000-0000-0000-0000000000c1' and voided_at is null), 2200.00, 'marking it paid records it');
select is((public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(5000), 2500), 5)).deposit, 2200.00, 'a paid deposit stays put');
select is((select amount from public.payments where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'deposit'), 2200.00, 'on its line too');
select throws_like($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', (select id from ids where k = 'pro'), pg_temp.doc('Pro', pg_temp.items(2000), 1000), 6) $$, '%deposit%', 'the total can''t drop below a paid deposit');
select throws_like(format('select public.unmake_portal_invoice(%L)', (select id from ids where k = 'pro')), '%paid%', 'no undo once something is paid');
update public.payments set paid_on = null where client_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'deposit';
select lives_ok(format('select public.unmake_portal_invoice(%L)', (select id from ids where k = 'pro')), 'undo while nothing is paid');
select is((select count(*)::int from public.payments where client_id = '00000000-0000-0000-0000-0000000000c1'), 0, 'takes the unpaid lines away');
select is((select kind from public.estimates where id = (select id from ids where k = 'pro')), 'estimate', 'and it is an estimate again');

-- Paid in full up front: no balance line
select lives_ok($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c2', (select id from ids where k = 'other'), pg_temp.doc('Basic', pg_temp.items(900), 900), 1) $$, 'the whole fee as the deposit');
select lives_ok(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'other')), 'becomes an invoice');
select results_eq($$ select kind, amount from public.payments where client_id = '00000000-0000-0000-0000-0000000000c2' $$, $$ values ('deposit', 900.00) $$, 'with one line');
select lives_ok($$ select public.save_portal_estimate('00000000-0000-0000-0000-0000000000c2', (select id from ids where k = 'other'), pg_temp.doc('Basic', pg_temp.items(1000), 900), 2) $$, 'an add-on');
select is((select count(*)::int from public.payments where client_id = '00000000-0000-0000-0000-0000000000c2' and kind = 'balance'), 1, 'adds the balance line it now needs');

-- ── One tool per wedding ──
select lives_ok(format('select public.unmake_portal_invoice(%L)', (select id from ids where k = 'other')), 'back to an estimate');
insert into public.estimates (client_id, label, total, deposit, wave_id, wave_kind, wave_number) values
  ('00000000-0000-0000-0000-0000000000c2', 'Your package', 900, 450, 'w9', 'invoice', '570605');
select throws_like(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'other')), '%Wave%', 'refused where a Wave invoice exists');

-- Typed and Wave rows behave as before
insert into public.estimates (id, client_id, label, total, deposit) values
  ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000c1', 'Typed', 700, 350);
select pg_temp.ana();
select is((select total from public.estimates where id = '00000000-0000-0000-0000-0000000000e9'), 700.00, 'a typed package shows at once, total untouched');
select lives_ok($$ select public.choose_estimate('00000000-0000-0000-0000-0000000000e9') $$, 'and can be chosen');
select pg_temp.chris();
delete from public.estimates where id = '00000000-0000-0000-0000-0000000000e9';
select is((select count(*)::int from public.estimates where id = '00000000-0000-0000-0000-0000000000e9'), 0, 'and deleted');

-- A number written in a contract is never given out again
reset role;
insert into public.contracts (client_id, source, status, fields) values
  ('00000000-0000-0000-0000-0000000000c1', 'uploaded', 'signed', '{"wave_invoice_no":"CD-570605-A"}');
set local role authenticated; select pg_temp.chris();
select is((public.save_portal_estimate('00000000-0000-0000-0000-0000000000c1', null, pg_temp.doc('Advanced', pg_temp.items(10), 5), null)).number, 'CD-570605-A2', 'a number in a contract is taken');

-- ── The lines keep up with the invoice (found in review, 2026-12-22) ──
reset role;
insert into public.clients (id, name, wedding_date, email, portal_on, stage, balance_days)
select ('00000000-0000-0000-0000-0000000000d' || n)::uuid, 'W' || n, ('2057-09-0' || n)::date, 'w' || n || '@test.invalid', true, 'quoted', 30 from generate_series(1, 5) n;
insert into public.client_members (client_id, email, display_name) values ('00000000-0000-0000-0000-0000000000d5', 'ana@test.invalid', 'Ana');
set local role authenticated; select pg_temp.chris();
create function pg_temp.w(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000d' || n)::uuid $$;
create function pg_temp.new_shown(n int, p numeric, d numeric) returns void language plpgsql as $$
declare v uuid;
begin
  v := (public.save_portal_estimate(pg_temp.w(n), null, pg_temp.doc('Pro', pg_temp.items(p), d), null)).id;
  perform public.publish_portal_estimate(v, true);
  insert into ids values ('w' || n, v);
end $$;
create function pg_temp.save(n int, p numeric, d numeric, more jsonb default '{}') returns void language sql as $$
  select public.save_portal_estimate(pg_temp.w(n), e.id, pg_temp.doc('Pro', pg_temp.items(p), d, more), e.revision)
    from public.estimates e where e.id = (select id from ids where k = 'w' || n) $$;
create function pg_temp.lines(n int) returns text language sql as $$
  select string_agg(kind || ' ' || coalesce(amount::text, 'auto') || ' ' || coalesce(due_date::text, '-') || case when paid_on is not null then ' paid' else '' end, ', ' order by sort, created_at, amount)
    from public.payments where client_id = pg_temp.w(n) $$;

-- A balance amount typed earlier, or frozen by Mark paid then Mark unpaid, goes back to following the total
insert into public.payments (client_id, kind, label, amount, sort) values (pg_temp.w(1), 'balance', 'Balance', 1500, 1);
select pg_temp.new_shown(1, 4000, 2000);
select public.make_portal_invoice(id) from ids where k = 'w1';
select is(pg_temp.lines(1), 'balance auto 2057-08-02, deposit 2000.00 2056-12-31', 'a typed balance amount is replaced by the worked-out one');
update public.payments set amount = 2000 where client_id = pg_temp.w(1) and kind = 'balance';
select pg_temp.save(1, 5000, 2000);
select is((select amount from public.payments where client_id = pg_temp.w(1) and kind = 'balance'), null, 'so an add-on is never left off every line');
update public.payments set amount = 3000, paid_on = '2057-08-01' where client_id = pg_temp.w(1) and kind = 'balance';
select pg_temp.save(1, 5500, 2000);
select is((select amount from public.payments where client_id = pg_temp.w(1) and kind = 'balance'), 3000.00, 'a paid balance is never touched');

-- Lines that link to Wave
insert into public.payments (client_id, kind, label, amount, wave_url, sort) values (pg_temp.w(2), 'deposit', 'Deposit', 500, 'https://link.waveapps.com/x', 1);
select pg_temp.new_shown(2, 4000, 2000);
select throws_like(format('select public.make_portal_invoice(%L)', (select id from ids where k = 'w2')), '%Wave%', 'refused where a line pays on Wave');
delete from public.payments where client_id = pg_temp.w(2);

-- A deposit Chris split or re-dated stays as he left it
select public.make_portal_invoice(id) from ids where k = 'w2';
update public.payments set due_date = '2057-01-15' where client_id = pg_temp.w(2) and kind = 'deposit';
select pg_temp.save(2, 4000, 2000, '{"memo":"typo fixed"}');
select is(pg_temp.lines(2), 'deposit 2000.00 2057-01-15, balance auto 2057-08-03', 'a note edit leaves an extended due date alone');
update public.payments set amount = 1000 where client_id = pg_temp.w(2) and kind = 'deposit';
insert into public.payments (client_id, kind, label, amount, due_date, sort) values (pg_temp.w(2), 'deposit', 'Deposit 2', 1000, '2057-02-15', 3);
select pg_temp.save(2, 4600, 2300);
select is(pg_temp.lines(2), 'deposit 1000.00 2057-01-15, balance auto 2057-08-03, deposit 1000.00 2057-02-15', 'a split deposit is left alone, and the balance takes the difference');

-- A deposit already paid that is smaller than the package's
insert into public.payments (client_id, kind, label, amount, paid_on, sort) values (pg_temp.w(3), 'deposit', 'Deposit', 500, '2056-12-02', 1);
select pg_temp.new_shown(3, 900, 900);
select public.make_portal_invoice(id) from ids where k = 'w3';
select is(pg_temp.lines(3), 'deposit 500.00 - paid, balance auto 2057-08-04', 'what is still owed gets a balance line');

-- The invoice stays the chosen package, whoever writes
select throws_like(format('update public.clients set chosen_estimate_id = null where id = %L', pg_temp.w(3)), '%invoice%', 'the pick can''t be cleared from under an invoice');

-- A number the couple has seen is never given to another package
select pg_temp.new_shown(4, 100, 50);
delete from public.estimates where id = (select id from ids where k = 'w4');
select is((public.save_portal_estimate(pg_temp.w(4), null, pg_temp.doc('Pro', pg_temp.items(200), 100), null)).number, 'CD-570904-P2', 'a shown number is used up');
delete from public.estimates where client_id = pg_temp.w(4);
select is((public.save_portal_estimate(pg_temp.w(4), null, pg_temp.doc('Pro', pg_temp.items(200), 100), null)).number, 'CD-570904-P2', 'a deleted draft''s number is free');

-- Choosing a price that changed since the page was opened
select pg_temp.new_shown(5, 4000, 2000);
select pg_temp.save(5, 4500, 2250);
select pg_temp.ana();
select throws_like(format('select public.choose_estimate(%L, 1)', (select id from ids where k = 'w5')), '%changed%', 'an old price can''t be chosen');
select lives_ok(format('select public.choose_estimate(%L, 2)', (select id from ids where k = 'w5')), 'the current one can');
select pg_temp.chris();

-- Too many lines say so
select throws_like(format('select public.save_portal_estimate(%L, null, %L, null)', pg_temp.w(4), pg_temp.doc('Pro', (select jsonb_agg(pg_temp.items(1)->0) from generate_series(1, 101)), 0)), '%100 lines%', 'more than 100 lines');

-- Deleting a wedding still works with a portal invoice in it
reset role;
insert into public.clients (id, name, wedding_date, email) values ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2057-08-01', 'e@test.invalid');
set local role authenticated; select pg_temp.chris();
insert into ids select 'gone', (public.save_portal_estimate('00000000-0000-0000-0000-0000000000c3', null, pg_temp.doc('Pro', pg_temp.items(10), 5), null)).id;
select public.publish_portal_estimate(id, true) from ids where k = 'gone';
select public.make_portal_invoice(id) from ids where k = 'gone';
reset role;
select lives_ok($$ delete from public.clients where id = '00000000-0000-0000-0000-0000000000c3' $$, 'a wedding with a portal invoice can be deleted');

set local role anon;
select throws_ok($$ select * from public.price_list_items $$, '42501', null, 'signed out: no price list');
select throws_ok($$ select public.make_portal_invoice(gen_random_uuid()) $$, '42501', null, 'signed out: no functions');
reset role;
select * from finish();
rollback;
