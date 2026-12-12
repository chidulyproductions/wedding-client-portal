// Which way the brochure runs. Pure so it can be tested; the database rules
// are the real guard, this only decides what to show.
export function decideMode({ status, hasSession, isMember, isAdmin = false }) {
  if (!status || !status.portal_on) return "legacy";
  if (!hasSession) return "signin";
  return isMember || isAdmin ? "portal" : "no-access";
}
