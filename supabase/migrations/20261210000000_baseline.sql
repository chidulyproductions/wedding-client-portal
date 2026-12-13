


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE TYPE "public"."wedding_selection_change_kind" AS ENUM (
    'insert',
    'update',
    'tombstone',
    'delete'
);


ALTER TYPE "public"."wedding_selection_change_kind" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."notify_dj_on_selection_change"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    AS $$
declare
  _url      constant text := 'https://lfnlftxqdelcrmbceiob.supabase.co/functions/v1/notify-dj';
  -- anon key (public, safe to commit)
  _key      constant text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxmbmxmdHhxZGVsY3JtYmNlaW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5Mzg5NDIsImV4cCI6MjA4ODUxNDk0Mn0._-XQuBtlKW0B87QDR6kF1wYU_0FQLjRnTPMJ7xIp59s';
  _payload  text;
begin
  _payload := jsonb_build_object(
    'client_key',      NEW.client_key,
    'section_id',      NEW.section_id,
    'old_song_title',  OLD.song_title,
    'old_artist',      OLD.artist,
    'old_spotify_url', OLD.spotify_url,
    'old_audio_url',   OLD.audio_url,
    'new_song_title',  NEW.song_title,
    'new_artist',      NEW.artist,
    'new_spotify_url', NEW.spotify_url,
    'new_audio_url',   NEW.audio_url
  )::text;

  begin
    perform pg_net.http_post(
      url     := _url,
      body    := _payload,
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'Authorization', 'Bearer ' || _key
      )
    );
  exception when others then
    raise warning 'notify_dj_on_selection_change: pg_net call failed: %', sqlerrm;
  end;

  return NEW;
end;
$$;


ALTER FUNCTION "public"."notify_dj_on_selection_change"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."wedding_selections_audit_fn"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_change_kind  wedding_selection_change_kind;
  v_target_id    uuid;
  v_client_key   text;
  v_section_id   text;
  v_entered_by   text;
  v_old          jsonb;
  v_new          jsonb;
begin
  if TG_OP = 'INSERT' then
    v_change_kind := 'insert';
    v_target_id   := NEW.id;
    v_client_key  := NEW.client_key;
    v_section_id  := NEW.section_id;
    v_entered_by  := NEW.entered_by;
    v_old         := null;
    v_new         := to_jsonb(NEW);

  elsif TG_OP = 'UPDATE' then
    -- Tombstone: a real selection had its spotify_url cleared. Check OLD for
    -- the __custom_def__ marker — the same UPDATE may have cleared song_title
    -- too, which would erase the marker before NEW-side classification could
    -- see it.
    if NEW.spotify_url is null
       and OLD.spotify_url is not null
       and (OLD.song_title is null or OLD.song_title <> '__custom_def__') then
      v_change_kind := 'tombstone';
    else
      v_change_kind := 'update';
    end if;
    v_target_id   := NEW.id;
    v_client_key  := NEW.client_key;
    v_section_id  := NEW.section_id;
    v_entered_by  := NEW.entered_by;
    v_old         := to_jsonb(OLD);
    v_new         := to_jsonb(NEW);

  elsif TG_OP = 'DELETE' then
    v_change_kind := 'delete';
    v_target_id   := OLD.id;
    v_client_key  := OLD.client_key;
    v_section_id  := OLD.section_id;
    v_entered_by  := OLD.entered_by;
    v_old         := to_jsonb(OLD);
    v_new         := null;
  end if;

  -- Audit gaps are acceptable; portal downtime is not. Wrap so any audit-path
  -- failure (constraint violation, lock timeout, storage pressure, schema
  -- drift) becomes a WARNING in the postgres log, not a failed client save.
  begin
    insert into wedding_selections_audit (
      target_id, target_client_key, target_section_id,
      change_kind, entered_by, old_data, new_data
    ) values (
      v_target_id, v_client_key, v_section_id,
      v_change_kind, v_entered_by, v_old, v_new
    );
  exception when others then
    raise warning 'wedding_selections_audit_fn: audit insert failed: %', sqlerrm;
  end;

  if TG_OP = 'DELETE' then
    return OLD;
  else
    return NEW;
  end if;
end;
$$;


ALTER FUNCTION "public"."wedding_selections_audit_fn"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."wedding_selections_set_entered_by_fn"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  v_role text;
begin
  v_role := coalesce(auth.role(), '');
  if v_role = 'authenticated' then
    NEW.entered_by := 'admin';
  elsif v_role = 'anon' then
    NEW.entered_by := 'client';
  elsif v_role = 'service_role' then
    NEW.entered_by := 'system';
  end if;
  -- else: direct psql / unknown role — leave caller-supplied value as-is.
  return NEW;
end;
$$;


ALTER FUNCTION "public"."wedding_selections_set_entered_by_fn"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."clients" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "name" "text" NOT NULL,
    "wedding_date" "date" NOT NULL,
    "email" "text" NOT NULL,
    "locked" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "deleted_at" timestamp with time zone,
    "last_notified_at" timestamp with time zone,
    "serato_link" "text"
);


ALTER TABLE "public"."clients" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."spotify_playlists" (
    "client_key" "text" NOT NULL,
    "section_id" "text" NOT NULL,
    "playlist_id" "text" NOT NULL,
    "playlist_name" "text" NOT NULL,
    "playlist_url" "text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."spotify_playlists" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."spotify_tokens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "access_token" "text" NOT NULL,
    "refresh_token" "text" NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."spotify_tokens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."wedding_selections" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_key" "text" NOT NULL,
    "section_id" "text" NOT NULL,
    "spotify_url" "text",
    "song_title" "text",
    "artist" "text",
    "notes" "text",
    "updated_at" timestamp without time zone DEFAULT "now"(),
    "user_id" "uuid",
    "entered_by" "text",
    "audio_url" "text",
    "audio_name" "text",
    "anchor_before" "text"
);


ALTER TABLE "public"."wedding_selections" OWNER TO "postgres";


COMMENT ON COLUMN "public"."wedding_selections"."entered_by" IS 'Who created or last modified this row. Expected values: ''client'' (client portal), ''admin'' (admin dashboard). NULL = unknown / pre-WED-6 row.';



COMMENT ON COLUMN "public"."wedding_selections"."audio_url" IS 'Public URL of an uploaded audio file in the client-audio bucket. Independent of spotify_url: a row may have either, both, or neither.';



COMMENT ON COLUMN "public"."wedding_selections"."audio_name" IS 'Human-readable name of the uploaded cut (e.g. "Quick Hitter"). Paired with audio_url; cleared whenever audio_url is.';



COMMENT ON COLUMN "public"."wedding_selections"."anchor_before" IS 'custom-def rows only: section_id this custom moment renders immediately before, on both the form and the brochure. Null = falls in the trailing custom-moments bucket.';



CREATE TABLE IF NOT EXISTS "public"."wedding_selections_audit" (
    "id" bigint NOT NULL,
    "target_id" "uuid",
    "target_client_key" "text" NOT NULL,
    "target_section_id" "text" NOT NULL,
    "change_kind" "public"."wedding_selection_change_kind" NOT NULL,
    "entered_by" "text",
    "old_data" "jsonb",
    "new_data" "jsonb",
    "changed_at" timestamp with time zone DEFAULT "clock_timestamp"() NOT NULL
);


ALTER TABLE "public"."wedding_selections_audit" OWNER TO "postgres";


COMMENT ON TABLE "public"."wedding_selections_audit" IS 'Append-only audit log of every change to wedding_selections. Populated by trigger wedding_selections_audit_trg. Anon SELECT denied via RLS — service_role bypasses RLS for backend reads.';



CREATE SEQUENCE IF NOT EXISTS "public"."wedding_selections_audit_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."wedding_selections_audit_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."wedding_selections_audit_id_seq" OWNED BY "public"."wedding_selections_audit"."id";



ALTER TABLE ONLY "public"."wedding_selections_audit" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."wedding_selections_audit_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."spotify_playlists"
    ADD CONSTRAINT "spotify_playlists_pkey" PRIMARY KEY ("client_key", "section_id");



ALTER TABLE ONLY "public"."spotify_tokens"
    ADD CONSTRAINT "spotify_tokens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."wedding_selections_audit"
    ADD CONSTRAINT "wedding_selections_audit_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."wedding_selections"
    ADD CONSTRAINT "wedding_selections_client_key_section_id_key" UNIQUE ("client_key", "section_id");



ALTER TABLE ONLY "public"."wedding_selections"
    ADD CONSTRAINT "wedding_selections_client_section_unique" UNIQUE ("client_key", "section_id");



ALTER TABLE ONLY "public"."wedding_selections"
    ADD CONSTRAINT "wedding_selections_pkey" PRIMARY KEY ("id");



CREATE INDEX "clients_deleted_at_idx" ON "public"."clients" USING "btree" ("deleted_at");



CREATE INDEX "idx_audit_changed_at" ON "public"."wedding_selections_audit" USING "btree" ("changed_at");



CREATE INDEX "idx_audit_client_key" ON "public"."wedding_selections_audit" USING "btree" ("target_client_key");



CREATE OR REPLACE TRIGGER "notify_dj_trigger" AFTER INSERT OR UPDATE ON "public"."wedding_selections" FOR EACH ROW EXECUTE FUNCTION "public"."notify_dj_on_selection_change"();



CREATE OR REPLACE TRIGGER "wedding_selections_audit_trg" AFTER INSERT OR DELETE OR UPDATE ON "public"."wedding_selections" FOR EACH ROW EXECUTE FUNCTION "public"."wedding_selections_audit_fn"();



CREATE OR REPLACE TRIGGER "wedding_selections_set_entered_by_trg" BEFORE INSERT OR UPDATE ON "public"."wedding_selections" FOR EACH ROW EXECUTE FUNCTION "public"."wedding_selections_set_entered_by_fn"();



ALTER TABLE ONLY "public"."clients"
    ADD CONSTRAINT "clients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."wedding_selections"
    ADD CONSTRAINT "wedding_selections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Allow anon insert on selections" ON "public"."wedding_selections" FOR INSERT TO "anon" WITH CHECK (true);



CREATE POLICY "Allow anon read/write" ON "public"."wedding_selections" TO "anon" USING (true) WITH CHECK (true);



CREATE POLICY "Allow anon update on selections" ON "public"."wedding_selections" FOR UPDATE TO "anon" USING (true) WITH CHECK (true);



CREATE POLICY "Allow authenticated delete on clients" ON "public"."clients" FOR DELETE TO "authenticated" USING (true);



CREATE POLICY "Allow authenticated delete on selections" ON "public"."wedding_selections" FOR DELETE TO "authenticated" USING (true);



CREATE POLICY "Allow authenticated insert on selections" ON "public"."wedding_selections" FOR INSERT TO "authenticated" WITH CHECK (true);



CREATE POLICY "Allow authenticated update on selections" ON "public"."wedding_selections" FOR UPDATE TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Authenticated users can read spotify_playlists" ON "public"."spotify_playlists" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "admin_insert_clients" ON "public"."clients" FOR INSERT WITH CHECK (true);



CREATE POLICY "audit_no_anon" ON "public"."wedding_selections_audit" FOR SELECT TO "anon" USING (false);



ALTER TABLE "public"."clients" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "clients_read_all" ON "public"."clients" FOR SELECT USING (("auth"."role"() = 'authenticated'::"text"));



CREATE POLICY "clients_update_all" ON "public"."clients" FOR UPDATE USING (("auth"."role"() = 'authenticated'::"text"));



ALTER TABLE "public"."spotify_playlists" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."wedding_selections_audit" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



GRANT ALL ON FUNCTION "public"."notify_dj_on_selection_change"() TO "anon";
GRANT ALL ON FUNCTION "public"."notify_dj_on_selection_change"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."notify_dj_on_selection_change"() TO "service_role";



GRANT ALL ON FUNCTION "public"."wedding_selections_audit_fn"() TO "anon";
GRANT ALL ON FUNCTION "public"."wedding_selections_audit_fn"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."wedding_selections_audit_fn"() TO "service_role";



GRANT ALL ON FUNCTION "public"."wedding_selections_set_entered_by_fn"() TO "anon";
GRANT ALL ON FUNCTION "public"."wedding_selections_set_entered_by_fn"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."wedding_selections_set_entered_by_fn"() TO "service_role";



GRANT ALL ON TABLE "public"."clients" TO "anon";
GRANT ALL ON TABLE "public"."clients" TO "authenticated";
GRANT ALL ON TABLE "public"."clients" TO "service_role";



GRANT ALL ON TABLE "public"."spotify_playlists" TO "anon";
GRANT ALL ON TABLE "public"."spotify_playlists" TO "authenticated";
GRANT ALL ON TABLE "public"."spotify_playlists" TO "service_role";



GRANT ALL ON TABLE "public"."spotify_tokens" TO "anon";
GRANT ALL ON TABLE "public"."spotify_tokens" TO "authenticated";
GRANT ALL ON TABLE "public"."spotify_tokens" TO "service_role";



GRANT ALL ON TABLE "public"."wedding_selections" TO "anon";
GRANT ALL ON TABLE "public"."wedding_selections" TO "authenticated";
GRANT ALL ON TABLE "public"."wedding_selections" TO "service_role";



GRANT ALL ON TABLE "public"."wedding_selections_audit" TO "anon";
GRANT ALL ON TABLE "public"."wedding_selections_audit" TO "authenticated";
GRANT ALL ON TABLE "public"."wedding_selections_audit" TO "service_role";



GRANT ALL ON SEQUENCE "public"."wedding_selections_audit_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."wedding_selections_audit_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."wedding_selections_audit_id_seq" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";









-- storage: copied from 20260805_audio_upload.sql (production state)
-- Public-read bucket. Object names are random UUIDs, so the URL is public but
-- not guessable. Limits are set on the bucket so they are enforced server-side,
-- not merely checked in the page.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'client-audio',
  'client-audio',
  true,
  26214400,  -- 25 MB
  array['audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac',
        'audio/wav','audio/x-wav','audio/flac','audio/ogg','audio/webm']
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Anonymous access, consistent with the existing trust model: RLS is already
-- off on wedding_selections and the anon key ships in the page. Scoped to this
-- one bucket so no other bucket inherits it.
drop policy if exists "client-audio anon read"   on storage.objects;
drop policy if exists "client-audio anon insert" on storage.objects;
drop policy if exists "client-audio anon delete" on storage.objects;

create policy "client-audio anon read"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'client-audio');

create policy "client-audio anon insert"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'client-audio');

create policy "client-audio anon delete"
  on storage.objects for delete to anon, authenticated
  using (bucket_id = 'client-audio');
