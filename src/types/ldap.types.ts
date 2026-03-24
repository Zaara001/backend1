/**
 * The normalised user object returned by LDAP after successful authentication.
 * Both MockLdapService and RealLdapService must return this exact shape.
 * Real LDAP attributes (mail, cn, department, etc.) are mapped INTO this type
 * inside ldap.service.ts — nothing outside that file ever sees raw LDAP data.
 */
export interface LdapUser {
  email: string;      // maps from:  mail  (real LDAP)
  name: string;       // maps from:  cn / displayName
  department: string; // maps from:  department / ou
}