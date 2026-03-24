/**
 * LDAP Service
 *
 * Public API:  ldapService.authenticate(email, password) → LdapUser | null
 *
 * Returns LdapUser on success, null on any failure.
 * Auth service never sees raw LDAP data — only this clean type.
 *
 * IMPORTANT — Mock directory emails MUST match emails in your User DB table.
 * LDAP only authenticates. Your DB must have the user record for login to succeed.
 *
 * SWITCHING TO REAL LDAP:
 *   1. npm install ldapts
 *   2. Set USE_MOCK_LDAP=false in .env
 *   3. Fill the real LDAP vars in .env
 *   4. Uncomment realAuthenticate() below.
 *   Nothing outside this file changes.
 */

import { ldapConfig } from "../config/ldap.config.js";
import type { LdapUser } from "../types/ldap.types.js";

interface MockEntry {
  email: string;
  password: string;
  name: string;
  department: string; // must exactly match Department.name in DB
}

/**
 * Mock LDAP directory.
 *
 * Rules:
 *   1. Emails here MUST match emails in your User DB table exactly.
 *   2. Department here MUST match Department.name in DB exactly.
 *   3. HR department → ADMIN role (derived by auth.service, not here).
 *
 * These match the seed.ts entries:
 *   - admin1@company.com and admin2@company.com → HR → ADMIN
 *   - employee3..50@company.com → random departments → EMPLOYEE
 *
 * For quick testing, a few employee entries are listed here.
 * Add more as needed to match your seeded DB rows.
 */
const MOCK_DIRECTORY: MockEntry[] = [
  // ── HR users → will get ADMIN role ────────────────────────────────────────
  {
    email: "admin1@company.com",
    password: "Admin@123",
    name: "HR Admin 1",
    department: "HR",
  },
  {
    email: "admin2@company.com",
    password: "Admin@123",
    name: "HR Admin 2",
    department: "HR",
  },
  // ── Non-HR users → will get EMPLOYEE role ─────────────────────────────────
  // These match seed employees (employee3–employee50 are in random departments).
  // Add the specific employee email + their department to test them.
  {
    email: "e086@company.com",
    password: "Emp@123",
    name: "Nivethetha E",
    department: "Development",
  },
  {
    email: "e061@company.com",
    password: "Emp@123",
    name: "Deepak A",
    department: "Sales",
  },
  {
    email: "0016@company.com",
    password: "Emp@123",
    name: "Karthik M K",
    department: "Finance",
  },
];

async function mockAuthenticate(
  email: string,
  password: string,
): Promise<LdapUser | null> {
  const entry = MOCK_DIRECTORY.find(
    (u) => u.email.toLowerCase() === email.toLowerCase(),
  );
  if (!entry) return null;
  if (entry.password !== password) return null;

  return {
    email: entry.email.toLowerCase(),
    name: entry.name,
    department: entry.department,
  };
}

/*
// ── REAL LDAP (uncomment when ready) ─────────────────────────────────────────
import { Client } from "ldapts";

async function realAuthenticate(
  email: string,
  password: string,
): Promise<LdapUser | null> {
  const client = new Client({ url: ldapConfig.url });
  try {
    await client.bind(ldapConfig.bindDn, ldapConfig.bindPassword);
    const filter = ldapConfig.searchFilter.replace("{{email}}", email);
    const { searchEntries } = await client.search(ldapConfig.baseDn, {
      scope: "sub",
      filter,
      attributes: ["dn", "mail", "cn", "displayName", "department"],
    });
    if (!searchEntries.length) return null;
    const entry = searchEntries[0];
    await client.bind(entry.dn, password);
    return {
      email: (entry.mail as string).toLowerCase(),
      name: (entry.displayName as string) || (entry.cn as string),
      department: (entry.department as string) || "Unknown",
    };
  } catch {
    return null;
  } finally {
    await client.unbind();
  }
}
*/

export const ldapService = {
  authenticate: async (
    email: string,
    password: string,
  ): Promise<LdapUser | null> => {
    if (ldapConfig.useMock) {
      return mockAuthenticate(email, password);
    }
    // return realAuthenticate(email, password);
    throw new Error(
      "Real LDAP not configured. Set USE_MOCK_LDAP=true or implement realAuthenticate().",
    );
  },
};
