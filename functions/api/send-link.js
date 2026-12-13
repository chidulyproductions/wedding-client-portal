import { handleSendLink } from "../../lib/send-link.js";

export async function onRequestPost({ request, env }) {
  return handleSendLink(request, env);
}
