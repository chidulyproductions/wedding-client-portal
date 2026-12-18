begin;
select no_plan();

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'chris@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'ana@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b2', 'ben@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b3', 'cy@test.invalid', now()),
  ('00000000-0000-0000-0000-0000000000b4', 'pat@test.invalid', now());
insert into public.admins (user_id) values ('00000000-0000-0000-0000-0000000000a1');
insert into public.clients (id, name, wedding_date, email, portal_on, stage) values
  ('00000000-0000-0000-0000-0000000000c1', 'Ana & Ben', '2027-06-05', 'ana@test.invalid', true, 'booked'),
  ('00000000-0000-0000-0000-0000000000c2', 'Cy & Di', '2027-07-10', 'cy@test.invalid', true, 'booked');
insert into public.client_members (id, client_id, email, display_name, role) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'ana@test.invalid', 'Ana', 'couple'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'ben@test.invalid', 'Ben', 'couple'),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000c2', 'cy@test.invalid', 'Cy', 'couple'),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000c1', 'pat@test.invalid', 'Pat', 'planner');

-- ── Add-on requests ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', '  Uplights please  ') $$, 'couple saves a note');
select is((select body from public.addon_requests), 'Uplights please', 'note is trimmed and readable');
select is((select updated_by from public.addon_requests), 'Ana', 'note records who');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 1, 'first claim returns the note');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'second claim returns nothing');
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'Uplights please') $$, 'same text again');
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'unchanged text: no new email');
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', repeat('x', 1001)) $$, '22001', null, 'over 1,000 characters refused');
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c2', 'hi') $$, '42501', null, 'another wedding refused');
select throws_ok($$ insert into public.addon_requests (client_id, body) values ('00000000-0000-0000-0000-0000000000c2', 'x') $$, '42501', null, 'no direct insert');
select is_empty($$ update public.addon_requests set handled_at = now(), notified_at = updated_at returning client_id $$, 'couple cannot mark handled or silence the email');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b3","email":"cy@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.claim_addon_notice('00000000-0000-0000-0000-0000000000c1')), 0, 'non-member claims nothing');
reset role;
select ok((select notified_at = updated_at from public.addon_requests where client_id = '00000000-0000-0000-0000-0000000000c1'), 'non-member claim left notified_at alone');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
reset role;

update public.addon_requests set handled_at = now() where client_id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'Uplights and a sub') $$, 'partner edits the note');
select ok((select handled_at is null from public.addon_requests), 'an edit clears Mark handled');
select is((select updated_by from public.addon_requests), 'Ben', 'edit records the partner');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b4","email":"pat@test.invalid","role":"authenticated"}', true);
select lives_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'Uplights, a sub and a mic') $$, 'planner writes the add-on note');
select is((select updated_by from public.addon_requests), 'Pat', 'note records the planner');
select is((select count(*)::int from public.addon_requests), 1, 'planner reads the note');
reset role;

update public.clients set locked = true where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'y') $$, '42501', null, 'locked wedding refused');
reset role;
update public.clients set locked = false where id = '00000000-0000-0000-0000-0000000000c1';

set local role anon;
select throws_ok($$ select public.save_addon_request('00000000-0000-0000-0000-0000000000c1', 'x') $$, '42501', null, 'anon has no execute');
reset role;

-- ── Contracts ──
insert into public.contract_terms (late_fee_pct, load_in_hours, extra_labor_rate, music_due_days, timeline_due_days,
  damage_due_days, cancel_free_days, cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name, artist_signature_path)
values (1.5, 2, 75, 30, 14, 30, 180, 60, 50, 12, 12, 'Chris D.', '_artist/sig.png');
select throws_ok($$ insert into public.contract_terms (late_fee_pct, load_in_hours, extra_labor_rate, music_due_days, timeline_due_days,
  damage_due_days, cancel_free_days, cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name)
  values (1, 2, 0, 30, 14, 30, 60, 60, 50, 12, 12, 'Chris D.') $$, '23514', null, 'full-fee threshold must be below the free threshold');
-- v2 terms: no load-in, labor, music-due or free-days values; a refund window instead.
select lives_ok($$ insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days,
  cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name, artist_signature_path)
  values (2, 7, 60, 14, 31, 50, 12, 3, 'Chris D.', '_artist/sig.png') $$, 'v2 terms save without the removed columns');
select throws_ok($$ insert into public.contract_terms (late_fee_pct, timeline_due_days, damage_due_days, cancel_refund_days,
  cancel_full_days, cancel_mid_pct, reschedule_months, force_majeure_months, artist_name)
  values (2, 7, 60, 0, 31, 50, 12, 3, 'Chris D.') $$, '23514', null, 'refund window must be more than 0 days');

select lives_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v1',
  (select max(version) from public.contract_terms), '{}'::jsonb, 'Body one', 'sha-one', 'c1/contracts/one.pdf') $$, 'service issues a contract');
select is((select count(*)::int from public.contracts where status = 'issued'), 1, 'one issued contract');
-- Ids captured as the superuser, so the role switches below can't hide them.
create temp table ids on commit drop as select id as one from public.contracts where body = 'Body one';
grant select on ids to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select throws_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'v', 1, '{}'::jsonb, 'b', 's', 'p') $$, '42501', null, 'couple cannot issue');
select throws_ok($$ select public.record_contract_signature(null, null, null, null, null, null, 'portal', null, null, null) $$, '42501', null, 'couple cannot record directly');
select is((select count(*)::int from public.contracts), 0, 'contracts table is admin-only');
select is((select count(*)::int from public.contract_signatures), 0, 'signatures table is admin-only');
select is((select body from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 'Body one', 'member reads the contract through my_contract');
select is((select count(*)::int from public.my_contract('00000000-0000-0000-0000-0000000000c2')), 0, 'not another wedding''s');
select is((select member_name from public.contract_for_signing((select contract_id from public.my_contract('00000000-0000-0000-0000-0000000000c1')))), 'Ana', 'contract_for_signing names the member');
reset role;

insert into storage.objects (bucket_id, name) values
  ('client-docs', '00000000-0000-0000-0000-0000000000c1/contracts/sig-1.png'),
  ('client-docs', '00000000-0000-0000-0000-0000000000c1/contracts/c-1.pdf');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b4","email":"pat@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 1, 'planner reads the contract');
select is((select count(*)::int from public.contract_for_signing((select one from ids))), 0, 'planner cannot sign');
select is((select count(*)::int from public.contract_signatures), 0, 'planner reads no signature rows');
select throws_ok($$ insert into public.contract_signatures (contract_id, member_id, method) values ((select one from ids), '00000000-0000-0000-0000-0000000000d4', 'portal') $$,
  '42501', null, 'planner cannot write a signature row');
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs' and name like '%/contracts/sig-%'), 0,
  'planner cannot read the couple''s drawn signature images');
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs' and name like '%/contracts/c-%.pdf'), 1,
  'planner still reads the contract PDF');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'client-docs' and name like '%/contracts/sig-%'), 1,
  'the couple reads their own signature image');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b3","email":"cy@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.contract_for_signing((select one from ids))), 0, 'another wedding''s member cannot sign');
reset role;
update public.clients set locked = true where id = '00000000-0000-0000-0000-0000000000c1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.contract_for_signing((select one from ids))), 0, 'locked wedding: no signing');
reset role;
update public.clients set locked = false where id = '00000000-0000-0000-0000-0000000000c1';
update public.client_members set removed_at = now() where id = '00000000-0000-0000-0000-0000000000d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.contract_for_signing((select one from ids))), 0, 'removed member: no signing');
reset role;
update public.client_members set removed_at = null where id = '00000000-0000-0000-0000-0000000000d1';
reset role;

-- Signing (as the service role would)
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'issued'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig.png', null, 'portal', '203.0.113.9', 'UA', 'wrong-sha') $$,
  'P0001', 'stale', 'wrong fingerprint refused');
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'issued'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig.png', null, 'portal', '203.0.113.9', 'UA', 'sha-one') $$,
  'first signature recorded');
select is((select status from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c1' and status <> 'superseded'), 'signed', 'contract is signed');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana Example', 'c1/contracts/sig2.png', null, 'portal', null, null, 'sha-one') $$,
  '23505', null, 'same member cannot sign twice');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', null, null, 'c1/contracts/up.pdf', 'upload', null, null, 'sha-one') $$,
  'P0001', 'closed', 'no upload onto a signed contract');
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where status = 'signed'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', 'Ben Example', 'c1/contracts/sig3.png', null, 'portal', null, null, 'sha-one') $$,
  'partner signs too');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","email":"ana@test.invalid","role":"authenticated"}', true);
select is((select jsonb_array_length(signers) from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 2, 'two signers listed');
select ok((select i_signed from public.my_contract('00000000-0000-0000-0000-0000000000c1')), 'i_signed for Ana');
select ok((select not (row_to_json(m)::text like '%203.0.113.9%') from public.my_contract('00000000-0000-0000-0000-0000000000c1') m), 'my_contract never returns the IP');
select ok(pg_get_function_result('public.my_contract(uuid)'::regprocedure) !~ '(^|[ ,])(ip|user_agent) ', 'my_contract has no ip or user_agent column');
reset role;

-- Reissue keeps the signed one as superseded
select lives_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v1',
  (select max(version) from public.contract_terms), '{}'::jsonb, 'Body two', 'sha-two', 'c1/contracts/two.pdf') $$, 'reissue');
select is((select count(*)::int from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c1'), 2, 'old contract kept');
select is((select status from public.contracts where body = 'Body one'), 'superseded', 'old one superseded');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","email":"ben@test.invalid","role":"authenticated"}', true);
select is((select status from public.contract_for_signing((select one from ids))), 'superseded', 'a superseded contract comes back marked superseded (the function says refresh)');
reset role;
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body one'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', 'Ben', 'p', null, 'portal', null, null, 'sha-one') $$,
  'P0001', 'stale', 'cannot sign a superseded contract');
select throws_ok($$ insert into public.contracts (client_id, status, source, signed_pdf_path) values ('00000000-0000-0000-0000-0000000000c1', 'signed', 'uploaded', 'x.pdf') $$,
  '23505', null, 'only one current contract per wedding');

-- Upload settles a contract; no portal signing after it
select lives_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body two'),
  '00000000-0000-0000-0000-0000000000d2', 'ben@test.invalid', null, null, 'c1/contracts/up.pdf', 'upload', null, null, 'sha-two') $$, 'upload signs');
select is((select signed_pdf_path from public.contracts where body = 'Body two'), 'c1/contracts/up.pdf', 'uploaded file is the signed PDF');
select throws_ok($$ select public.record_contract_signature((select id from public.contracts where body = 'Body two'),
  '00000000-0000-0000-0000-0000000000d1', 'ana@test.invalid', 'Ana', 'p', null, 'portal', null, null, 'sha-two') $$,
  'P0001', 'closed', 'no portal signature after an upload');

-- Paper copy attached by Chris to a wedding with no issued contract
select lives_ok($$ select public.admin_attach_signed_contract('00000000-0000-0000-0000-0000000000c2', 'c2/contracts/paper.pdf') $$, 'attach paper copy');
select is((select status || '/' || source from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c2'), 'signed/uploaded', 'paper copy is a signed upload');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b3","email":"cy@test.invalid","role":"authenticated"}', true);
select is((select count(*)::int from public.contract_for_signing((select contract_id from public.my_contract('00000000-0000-0000-0000-0000000000c2')))), 0, 'an uploaded contract is not signed on the page');
reset role;
select lives_ok($$ select public.admin_issue_contract('00000000-0000-0000-0000-0000000000c1', 'wedding-2026-v1',
  (select max(version) from public.contract_terms), '{}'::jsonb, 'Body three', 'sha-three', 'c1/contracts/three.pdf') $$, 'issue a third');
select lives_ok($$ select public.admin_attach_signed_contract('00000000-0000-0000-0000-0000000000c1', 'c1/contracts/paper.pdf') $$, 'attach paper over an issued contract');
select is((select status from public.contracts where body = 'Body three'), 'superseded', 'the issued one is superseded');
select is((select count(*)::int from public.contracts where client_id = '00000000-0000-0000-0000-0000000000c1' and status <> 'superseded'), 1, 'one current contract');
select throws_ok($$ delete from public.clients where id = '00000000-0000-0000-0000-0000000000c1' $$, '23503', null, 'a wedding with contracts cannot be hard-deleted');

-- PNG signatures fit in client-docs
select ok((select 'image/png' = any(allowed_mime_types) from storage.buckets where id = 'client-docs'), 'client-docs takes PNG');

select * from finish();
rollback;
