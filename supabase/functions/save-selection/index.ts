import { isPortalOnKey } from '../_shared/portal_guard.ts';
import { serviceEnv } from '../_shared/admin.ts';
import { isAllowedWrite } from './allowed.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { clientKey, sectionId, notes, customDef } = await req.json();

    if (!clientKey || !sectionId) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (!isAllowedWrite(sectionId, customDef)) {
      return new Response(JSON.stringify({ error: 'Only custom moment definitions can be saved here' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (await isPortalOnKey(clientKey, serviceEnv())) {
      return new Response(JSON.stringify({ error: 'portal_on' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    // Save custom moment definition (label stored in notes, no spotify_url)
    await fetch(`${supabaseUrl}/rest/v1/wedding_selections`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': supabaseKey,
        'Authorization': `Bearer ${supabaseKey}`,
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        client_key: clientKey,
        section_id: sectionId,
        spotify_url: null,
        song_title: '__custom_def__',
        artist: null,
        notes: notes || null,
        updated_at: new Date().toISOString()
      })
    });

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});