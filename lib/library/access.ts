import type { Database } from "@/lib/database.types";

type AppRole = Database["public"]["Enums"]["app_role"];

/**
 * What the library screens offer. The database decides for itself (private.approves_library and the
 * policies on library_versions); this keeps people from being shown what it would refuse.
 */
export function libraryAccess(roles: readonly AppRole[]): { adds: boolean; approves: boolean; admin: boolean } {
  const doctor = roles.includes("doctor");
  const admin = roles.includes("admin");
  return { adds: doctor || admin, approves: doctor && admin, admin };
}
