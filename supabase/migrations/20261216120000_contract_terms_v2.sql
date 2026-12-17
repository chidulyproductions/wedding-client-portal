-- Contract template wedding-2026-v2 (Chris, 2026-12-16): the load-in, extra-labor
-- and music-due terms are gone, and cancellation is a full-refund window after
-- signing (cancel_refund_days), then cancel_mid_pct, then 100% inside
-- cancel_full_days. Old columns stay (nullable) so a v1 row still reads back.
alter table public.contract_terms
  add column cancel_refund_days int check (cancel_refund_days > 0),
  alter column load_in_hours drop not null,
  alter column extra_labor_rate drop not null,
  alter column music_due_days drop not null,
  alter column cancel_free_days drop not null,
  drop constraint contract_terms_check,
  -- The v1 rule, kept for rows that use the v1 columns.
  add constraint contract_terms_free_after_full check (cancel_free_days is null or cancel_full_days < cancel_free_days);
