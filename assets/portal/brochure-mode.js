// Which way the brochure runs. Pure so it can be tested; the database rules
// are the real guard, this only decides what to show.
export function decideMode({ status, hasSession, isMember, isAdmin = false }) {
  if (!status || !status.portal_on) return "legacy";
  if (!hasSession) return "signin";
  return isMember || isAdmin ? "portal" : "no-access";
}

// Does the page get the portal menu? On an old open link only Chris does:
// couples there have no other pages to go to, so nothing changes for them.
export function showsMenu({ mode, hasSession, isAdmin }) {
  if (mode === "portal") return true;
  return mode === "legacy" && hasSession && isAdmin;
}
