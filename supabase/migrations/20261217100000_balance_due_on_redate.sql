-- The balance is due 7 days before the wedding (contract section 3; Chris,
-- 2026-12-17). Re-dating a wedding moves its unpaid balance lines to match,
-- the way shift_todos_on_redate moves its to-dos. Paid lines keep their date.
create or replace function public.move_balance_on_redate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.wedding_date is not null and new.wedding_date is distinct from old.wedding_date then
    update public.payments
       set due_date = new.wedding_date - 7
     where client_id = new.id
       and kind = 'balance'
       and paid_on is null;
  end if;
  return new;
end $$;

drop trigger if exists move_balance_on_redate on public.clients;
create trigger move_balance_on_redate
  after update of wedding_date on public.clients
  for each row execute function public.move_balance_on_redate();

revoke all on function public.move_balance_on_redate() from public, anon, authenticated;
