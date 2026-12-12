-- pg_net installs in schema "net" (a schema named pg_net cannot exist: pg_ is reserved),
-- and net.http_post takes a jsonb body. The baseline's notify_dj_on_selection_change calls
-- pg_net.http_post with a text body; see the report. This function uses the working form.
-- Email Chris when a couple adds, checks or un-checks a to-do.
-- Chris's own changes, template seeding and private items send nothing.
create or replace function public.notify_chris_on_todo_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _url constant text := 'https://lfnlftxqdelcrmbceiob.supabase.co/functions/v1/notify-todo';
  -- anon key (public, safe to commit), same as notify_dj_on_selection_change
  _key constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmbmxmdHhxZGVsY3JtYmNlaW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5Mzg5NDIsImV4cCI6MjA4ODUxNDk0Mn0._-XQuBtlKW0B87QDR6kF1wYU_0FQLjRnTPMJ7xIp59s';
  _event text;
  _couple text;
  _by text;
begin
  if NEW.private or public.is_admin() or (TG_OP = 'INSERT' and NEW.created_by = 'template') then
    return NEW;
  end if;
  if TG_OP = 'INSERT' then
    _event := 'added';
    _by := public.member_display_name(NEW.client_id);
  elsif OLD.done_at is null and NEW.done_at is not null then
    _event := 'done';
    _by := NEW.done_by;
  elsif OLD.done_at is not null and NEW.done_at is null then
    _event := 'reopened';
    _by := public.member_display_name(NEW.client_id);
  else
    return NEW;
  end if;
  select name into _couple from public.clients where id = NEW.client_id;
  begin
    perform net.http_post(
      url     := _url,
      body    := jsonb_build_object('event', _event, 'couple', _couple, 'body', NEW.body, 'by', _by),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _key)
    );
  exception when others then
    -- A failed email must never block the couple's change.
    raise warning 'notify_chris_on_todo_change: net.http_post call failed: %', sqlerrm;
  end;
  return NEW;
end $$;

drop trigger if exists notify_chris_on_todo_change on public.todos;
create trigger notify_chris_on_todo_change
  after insert or update of done_at on public.todos
  for each row execute function public.notify_chris_on_todo_change();
