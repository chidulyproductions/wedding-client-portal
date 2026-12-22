-- Re-dating a wedding moves its unpaid balance to its balance_days before the new
-- date (7 for weddings booked before contract v3; 230 covers 30). Paid lines and other kinds stay.
begin;
select no_plan();

insert into public.clients (id, name, wedding_date, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2057-06-05', 'ana@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2057-07-10', 'cy@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c3', 'Ed & Flo', '2057-08-14', 'ed@test.invalid');
update public.clients set balance_days = 7;
insert into public.payments (client_id, kind, label, amount, due_date, paid_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'balance', 'Balance', null, '2057-05-29', null),
  ('00000000-0000-0000-0000-0000000000c3', 'balance', 'Old balance', 500, '2057-05-01', '2057-04-30'),
  ('00000000-0000-0000-0000-0000000000c1', 'deposit', 'Deposit', 1000, '2056-12-01', null),
  ('00000000-0000-0000-0000-0000000000c2', 'balance', 'Balance', null, '2057-07-03', null);

update public.clients set wedding_date = '2057-01-03' where id = '00000000-0000-0000-0000-0000000000c1';
update public.clients set wedding_date = '2057-09-18' where id = '00000000-0000-0000-0000-0000000000c3';
select is((select due_date from payments where label = 'Balance' and client_id = '00000000-0000-0000-0000-0000000000c1'),
  '2056-12-27'::date, 'unpaid balance moves to 7 days before the new date, across a year end');
select is((select due_date from payments where label = 'Old balance'), '2057-05-01'::date, 'a paid balance keeps its date');
select is((select due_date from payments where label = 'Deposit'), '2056-12-01'::date, 'a deposit line is not touched');
select is((select due_date from payments where client_id = '00000000-0000-0000-0000-0000000000c2'), '2057-07-03'::date,
  'another wedding is not touched');

update public.clients set name = 'Ana & Ben B' where id = '00000000-0000-0000-0000-0000000000c1';
select is((select due_date from payments where label = 'Balance' and client_id = '00000000-0000-0000-0000-0000000000c1'),
  '2056-12-27'::date, 'an update that keeps the date changes nothing');

select * from finish();
rollback;
