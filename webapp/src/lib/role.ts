export type RoleId = "client" | "admin" | "master";

/** Which role's screens this route belongs to. */
export const roleOf = (path: string): RoleId => (/^\/admin(\/|$)/.test(path) ? "admin" : /^\/master(\/|$)/.test(path) ? "master" : "client");
