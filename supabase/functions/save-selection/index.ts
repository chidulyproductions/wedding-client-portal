import { isLockedKey, isPortalOnKey } from '../_shared/portal_guard.ts';
import { serviceEnv } from '../_shared/admin.ts';
import { isAllowedWrite } from './allowed.ts';
import { writeCustomDef } from './write.ts';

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

    if (await isLockedKey(clientKey, serviceEnv())) {
      return new Response(JSON.stringify({ error: 'locked' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Label stored in notes, no spotify_url. Throws on a failed write,
    // which the catch below turns into a 500.
    const { url, serviceKey } = serviceEnv();
    await writeCustomDef({ url, key: serviceKey }, clientKey, sectionId, notes);

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err) {
    // Details go to the function log, not to the public caller.
    console.error('save-selection failed:', err);
    return new Response(JSON.stringify({ error: 'Save failed' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});