// OAuth `state` for the Spotify connect flow: "<nonce>.<expiresAtMs>.<hmac>".
// Only a server that knows the secret can mint one, and spotify-auth mints it
// only for the signed-in admin, so the callback can refuse a consent that
// someone else started (which would otherwise replace Chris's stored token).
// Stateless on purpose: no table to clean up.
const TTL_MS = 10 * 60_000;

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signState(secret: string, now = Date.now()): Promise<string> {
  const body = `${crypto.randomUUID()}.${now + TTL_MS}`;
  return `${body}.${await hmac(secret, body)}`;
}

export async function verifyState(secret: string, state: string | null, now = Date.now()): Promise<boolean> {
  if (!state) return false;
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  const [nonce, exp, mac] = parts;
  const expected = await hmac(secret, `${nonce}.${exp}`);
  // Constant-time compare of two hex strings of equal length.
  if (mac.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return false;
  return Number(exp) > now;
}
