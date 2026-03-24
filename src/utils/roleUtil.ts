/**
 * Role Utility
 *
 * Single source of truth for role determination.
 * Role is NOT stored in the database — it is always derived from department.
 *
 * Rule: HR department → ADMIN, all other departments → EMPLOYEE
 *
 * If your HR department is named differently in the DB, change ONLY this constant.
 */

export const HR_DEPARTMENT_NAME = "HR";

/**
 * Derives a user's role from their department name.
 * Used everywhere role is needed: auth, JWT, API responses.
 */
export const getDepartmentRole = (departmentName: string): "ADMIN" | "EMPLOYEE" => {
  return departmentName === HR_DEPARTMENT_NAME ? "ADMIN" : "EMPLOYEE";
};