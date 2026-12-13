type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

// Writes a custom-moment definition row. on_conflict makes a re-save of the
// same id an update rather than a 409, and a failed write throws so the
// caller can report it instead of answering { success: true }.
export async function writeCustomDef(
  env: { url: string; key: string },
  clientKey: string,
  sectionId: string,
  notes: string | null,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const res = await fetchImpl(
    `${env.url}/rest/v1/wedding_selections?on_conflict=client_key,section_id`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': env.key,
        'Authorization': `Bearer ${env.key}`,
        'Prefer': 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        client_key: clientKey,
        section_id: sectionId,
        spotify_url: null,
        song_title: '__custom_def__',
        artist: null,
        notes: notes || null,
        updated_at: new Date().toISOString(),
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`write failed: ${res.status} ${await res.text()}`);
  }
}
