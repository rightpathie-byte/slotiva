import { drizzle, type AnyD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

/** AnyD1Database = the Workers D1Database (also lets tests pass a node:sqlite stand-in, tests/helpers/d1.ts). */
export function getDb(d1: AnyD1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof getDb>;
