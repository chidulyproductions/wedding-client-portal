begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true);
insert into public.client_members (client_id, email, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana');
delete from public.todo_template;
insert into public.todo_template (owner, body, days_before, private, sort) values
  ('couple', 'Pick ceremony songs', 60, false, 1);

-- Part 1: a couple's change succeeds with the trigger in place.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select todo_add('00000000-0000-0000-0000-0000000000c1', 'Send timeline', null) $$, 'add succeeds');
select lives_ok($$ select todo_set_done((select id from todos where body = 'Send timeline'), true) $$, 'check-off succeeds');
reset role;

-- Part 2: pg_net queues each call in net.http_request_queue; inside this transaction nothing is
-- actually sent, and the rollback discards the queue.
delete from net.http_request_queue;

-- Chris's own actions and template seeding send nothing.
delete from todos where client_id = '00000000-0000-0000-0000-0000000000c1';
update clients set portal_on = false where id = '00000000-0000-0000-0000-0000000000c1';
update clients set portal_on = true where id = '00000000-0000-0000-0000-0000000000c1';
select is((select count(*) from todos where created_by = 'template')::int, 1, 'template seeded');
select is((select count(*) from net.http_request_queue)::int, 0, 'template seeding sends nothing');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","email":"chris@test.invalid","role":"authenticated"}', true);
select admin_todo_upsert(null, '00000000-0000-0000-0000-0000000000c1', 'couple', 'Chris added', null, false);
select admin_todo_upsert(null, '00000000-0000-0000-0000-0000000000c1', 'chris', 'Secret prep', null, true);
select admin_todo_set_done((select id from todos where body = 'Chris added'), true);
reset role;
select is((select count(*) from net.http_request_queue)::int, 0, 'Chris adding or checking off sends nothing');

-- Couple actions each send one email to the notify-todo function.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select todo_add('00000000-0000-0000-0000-0000000000c1', 'Pick first dance', null);
select todo_set_done((select id from todos where body = 'Pick first dance'), true);
select todo_set_done((select id from todos where body = 'Pick first dance'), false);
select todo_edit((select id from todos where body = 'Pick first dance'), 'Pick first dance song', null);
reset role;
select is((select count(*) from net.http_request_queue)::int, 3, 'add, done, reopened send; edit does not');
select is((select convert_from(body,'utf8')::jsonb->>'event' from net.http_request_queue order by id limit 1), 'added', 'first is added');
select is((select convert_from(body,'utf8')::jsonb from net.http_request_queue order by id limit 1),
  jsonb_build_object('todo_id', (select id from todos where body = 'Pick first dance song'), 'event', 'added'),
  'payload is exactly todo_id and event');
select is((select count(*) from net.http_request_queue where convert_from(body,'utf8') like '%Pick first dance%' or convert_from(body,'utf8') like '%Ana%')::int, 0, 'no to-do text or names in any payload');
select is((select array_agg(convert_from(body,'utf8')::jsonb->>'event' order by id) from net.http_request_queue), array['added','done','reopened'], 'event order');
select ok((select bool_and(url like '%/functions/v1/notify-todo') from net.http_request_queue), 'posts to notify-todo');

select * from finish();
rollback;
