/**
 * LDAP Configuration
 *
 * Development: set USE_MOCK_LDAP=true — no real LDAP server needed.
 * Production:  set USE_MOCK_LDAP=false and fill in the real values below.
 *
 * When switching to real LDAP later, ONLY ldap.service.ts changes.
 * Everything else (auth.service, controller, routes) stays untouched.
 */
export const ldapConfig = {
  useMock: process.env.USE_MOCK_LDAP?.trim() === "true",

  // Real LDAP server settings (ignored when useMock = true)
  url: process.env.LDAP_URL || "",
  baseDn: process.env.LDAP_BASE_DN || "",
  bindDn: process.env.LDAP_BIND_DN || "",
  bindPassword: process.env.LDAP_BIND_PASSWORD || "",

  // e.g. "(mail={{email}})"  — {{email}} is replaced at runtime
  searchFilter: process.env.LDAP_SEARCH_FILTER || "(mail={{email}})",
};
