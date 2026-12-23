// Opens a portal-made estimate or invoice as a PDF (Edge Function estimate-pdf, which
// builds it from what this person is allowed to read). Resolves to an error message, or
// "" when it opened. Call it straight from the click, so popup blockers allow the tab.
import { SUPABASE_URL } from "/assets/portal/config.js";

export async function openEstimatePdf(id, getToken) {
  const win = window.open("", "_blank");
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/estimate-pdf`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + await getToken() }, body: JSON.stringify({ id }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Couldn't open the PDF, try again.");
    const url = URL.createObjectURL(await res.blob());
    if (win) win.location.href = url; else location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return "";
  } catch (e) {
    if (win) win.close();
    return e instanceof TypeError ? "Couldn't open the PDF. Check your connection and try again." : e.message;
  }
}
