import "@supabase/functions-js/edge-runtime.d.ts"
import { bearer, isAdminToken, serviceEnv } from "../_shared/admin.ts";
import { issueState } from "../_shared/oauth_state.ts";

const SPOTIFY_CLIENT_ID = Deno.env.get("SPOTIFY_CLIENT_ID")!;
const SPOTIFY_REDIRECT_URI = Deno.env.get("SPOTIFY_REDIRECT_URI")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SCOPES = [
  "playlist-modify-private",
  "playlist-modify-public",
  "playlist-read-private",
].join(" ");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Admin-only. Returns the Spotify consent URL with a one-time `state`, which
// spotify-callback checks before storing any token. The admin page calls this
// with its session and then navigates to the URL.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  if (!SPOTIFY_CLIENT_ID || !SPOTIFY_REDIRECT_URI) {
    return json({ error: "Spotify env vars not configured" }, 500);
  }
  const env = serviceEnv();
  if (!(await isAdminToken(bearer(req), env))) return json({ error: "admin only" }, 403);

  let state: string;
  try {
    state = await issueState(env);
  } catch (e) {
    console.error("spotify-auth:", e instanceof Error ? e.message : e);
    return json({ error: "Couldn't start the Spotify connection. Try again." }, 502);
  }
  const params = new URLSearchParams({
    response_type: "code",
    client_id: SPOTIFY_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: SPOTIFY_REDIRECT_URI,
    state,
  });
  return json({ url: `https://accounts.spotify.com/authorize?${params.toString()}` });
});
