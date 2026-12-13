import "@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { consumeState } from "../_shared/oauth_state.ts";

const SPOTIFY_CLIENT_ID = Deno.env.get("SPOTIFY_CLIENT_ID")!;
const SPOTIFY_CLIENT_SECRET = Deno.env.get("SPOTIFY_CLIENT_SECRET")!;
const SPOTIFY_REDIRECT_URI = Deno.env.get("SPOTIFY_REDIRECT_URI")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ADMIN_URL = "https://clients.chiduly.com/admin";

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  if (error || !code) {
    return Response.redirect(`${ADMIN_URL}?spotify_error=${encodeURIComponent(error ?? "no_code")}`, 302);
  }
  // Only a consent the admin started (spotify-auth issued its one-time state)
  // may replace the stored token. The state is used up here, so a replayed
  // link is refused.
  const env = { url: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY };
  if (!(await consumeState(env, url.searchParams.get("state")))) {
    return Response.redirect(`${ADMIN_URL}?spotify_error=bad_state`, 302);
  }

  let tokenRes: Response;
  try {
    tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${btoa(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`)}`,
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: SPOTIFY_REDIRECT_URI,
      }),
    });
  } catch (e) {
    console.error("Token exchange failed:", e instanceof Error ? e.message : e);
    return Response.redirect(`${ADMIN_URL}?spotify_error=token_exchange_failed`, 302);
  }

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    console.error("Token exchange failed:", err);
    return Response.redirect(`${ADMIN_URL}?spotify_error=token_exchange_failed`, 302);
  }

  const tokens = await tokenRes.json();
  const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { error: dbError } = await supabase.from("spotify_tokens").upsert({
    id: "00000000-0000-0000-0000-000000000001",
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  });

  if (dbError) {
    console.error("Failed to store tokens:", dbError.message);
    return Response.redirect(`${ADMIN_URL}?spotify_error=db_write_failed`, 302);
  }

  return Response.redirect(`${ADMIN_URL}?spotify_connected=true`, 302);
});
