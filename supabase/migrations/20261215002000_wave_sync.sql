-- Wave sync: the admin page's "Pull from Wave" fills a wedding's estimate and
-- payment lines from a Wave invoice or estimate (Edge Function wave-sync, which
-- writes with the service role). Design: docs/designs/wave-sync.md.

-- ── Estimates: the line items the couple reads, and where the row came from ──
alter table public.estimates
  add column items     jsonb not null default '[]'::jsonb,
  add column discounts jsonb not null default '[]'::jsonb,
  -- Wave's own id for the invoice or estimate (stable; the number can be edited
  -- in Wave). A row without one was typed in by Chris; a pull touches it only
  -- when an invoice takes over the chosen package (docs/designs/wave-sync.md).
  add column wave_id          text,
  add column wave_kind        text,
  add column wave_number      text,
  add column wave_modified_at timestamptz,
  add constraint estimates_items_array     check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 100),
  add constraint estimates_discounts_array check (jsonb_typeof(discounts) = 'array' and jsonb_array_length(discounts) <= 20),
  add constraint estimates_wave_kind check (wave_kind is null or wave_kind in ('invoice', 'estimate')),
  add constraint estimates_wave_number_len check (wave_number is null or length(wave_number) <= 40),
  -- A Wave document backs at most one estimate per wedding, so a second pull
  -- updates it instead of adding a copy.
  add constraint estimates_wave_unique unique (client_id, wave_id);

-- ── Payments: the line a pull owns ("<wave id>#deposit" / "#balance") ──
alter table public.payments
  add column wave_id text,
  add constraint payments_wave_id_len check (wave_id is null or length(wave_id) <= 200),
  add constraint payments_wave_unique unique (client_id, wave_id);
