begin;
select no_plan();
select has_table('public', 'clients', 'clients exists locally');
select has_table('public', 'wedding_selections', 'wedding_selections exists locally');
select has_column('public', 'wedding_selections', 'audio_url', 'audio_url exists');
select * from finish();
rollback;
