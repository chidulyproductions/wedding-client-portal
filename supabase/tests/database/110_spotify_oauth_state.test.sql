-- Migration 20261213001100: one-time Spotify OAuth state.
begin;
select no_plan();

-- Only the service role can mint or use a state.
set local role anon;
select throws_ok($$ select public.new_spotify_oauth_state() $$, '42501', null, 'anon cannot mint a state');
select throws_ok($$ select public.consume_spotify_oauth_state('x') $$, '42501', null, 'anon cannot use a state');
select throws_ok($$ select * from public.spotify_oauth_states $$, '42501', null, 'anon cannot read states');
reset role;
set local role authenticated;
select throws_ok($$ select public.new_spotify_oauth_state() $$, '42501', null, 'a signed-in user cannot mint a state');
reset role;

set local role service_role;
create temp table s on commit drop as select public.new_spotify_oauth_state() as v;
select is(length((select v from s)), 64, 'a state is 64 hex characters');
select is(public.consume_spotify_oauth_state((select v from s)), true, 'a fresh state is accepted');
select is(public.consume_spotify_oauth_state((select v from s)), false, 'the same state is refused the second time');
select is(public.consume_spotify_oauth_state('made-up'), false, 'an unknown state is refused');
select is(public.consume_spotify_oauth_state(null), false, 'a missing state is refused');

-- An expired state is refused, and minting clears expired ones.
insert into public.spotify_oauth_states (state, expires_at) values ('old', now() - interval '1 minute');
select is(public.consume_spotify_oauth_state('old'), false, 'an expired state is refused');
insert into public.spotify_oauth_states (state, expires_at) values ('old2', now() - interval '1 minute');
select public.new_spotify_oauth_state();
select is((select count(*)::int from public.spotify_oauth_states where state = 'old2'), 0, 'minting clears expired states');
reset role;

select * from finish();
rollback;
