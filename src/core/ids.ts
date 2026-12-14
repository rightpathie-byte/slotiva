// Record ids are text (06-architecture §6): made in code before the insert, so one D1 batch can reference them.

/** New random id for a record. */
export function newId(): string {
  return crypto.randomUUID();
}

/**
 * Deterministic id of a preset catalog item inside one tenant ("<tenantId>:m:oksana").
 * The same id is used while the catalog lives in code (demo) and after it is copied to D1,
 * so bookings made before the copy keep pointing at the right master/service.
 */
export function presetItemId(tenantId: string, kind: "loc" | "cat" | "svc" | "m" | "wh" | "br", key: string): string {
  return `${tenantId}:${kind}:${key}`;
}
