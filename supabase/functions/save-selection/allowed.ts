// save-selection writes with the service-role key, so database rules don't
// apply to it. The client page calls it only for custom moment definitions
// (saveCustomMomentDef), so that is all it may write. Anything else, above all
// the admin-only "admin-reply" and "dj-setup-link" rows, is refused.
const CUSTOM_DEF = /^custom-def-[A-Za-z0-9_-]{1,80}$/;

export function isAllowedWrite(sectionId: unknown, customDef: unknown): boolean {
  return customDef === true && typeof sectionId === "string" && CUSTOM_DEF.test(sectionId);
}
