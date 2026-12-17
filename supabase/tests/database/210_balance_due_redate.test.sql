-- Re-dating a wedding moves its unpaid balance to 7 days before the new date
-- (contract section 3; Chris, 2026-12-17). Paid lines and other kinds stay.
begin;
select no_plan();

insert into public.clients (id, name, wedding_date, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2027-08-14', 'ed@test.invalid');
insert into public.payments (client_id, kind, label, amount, due_date, paid_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', null, '2027-05-29', null),
  ('00000000-0000-0000-0000-0000000000c3', 'balance', 'Old balance', 500, '2027-05-01', '2027-04-30'),
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1000, '2026-12-01', null),
  ('00000000-0000-0000-0000-0000000000c2', 'balance', 'Balance', null, '2027-07-03', null);

update public.clients set wedding_date = '2027-01-03' where id = '00000000-0000-0000-0000-0000000000c1';
update public.clients set wedding_date = '2027-09-18' where id = '00000000-0000-0000-0000-0000000000c3';
select is((select due_date from payments where label = 'Balance' and client_id = '00000000-0000-0000-0000-0000000000c1'),
  '2026-12-27'::date, 'unpaid balance moves to 7 days before the new date, across a year end');
select is((select due_date from payments where label = 'Old balance'), '2027-05-01'::date, 'a paid balance keeps its date');
select is((select due_date from payments where label = 'Deposit'), '2026-12-01'::date, 'a deposit line is not touched');
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c2'), '2027-07-03'::date,
  'another wedding is not touched');

update public.clients set name = 'Ana & Ben B' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select due_date from payments where label = 'Balance' and client_id = '00000000-0000-0000-0000-0000000000c1'),
  '2026-12-27'::date, 'an update that keeps the date changes nothing');

select * from finish();
rollback;
