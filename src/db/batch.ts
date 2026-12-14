import { sql, type SQL } from "drizzle-orm";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "./client";

/**
 * D1 allows at most 100 bound parameters per SQL statement, and drizzle binds every column
 * of a row (defaults included). So multi-row inserts are split into chunks.
 */
export const D1_MAX_PARAMS = 100;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Rows per multi-row insert for a table with `columns` columns (+ `extraParams` bound elsewhere in the statement). */
export function rowsPerInsert(columns: number, extraParams = 0): number {
  return Math.max(1, Math.floor((D1_MAX_PARAMS - extraParams) / columns));
}

/** Runs statements in one D1 batch (one round trip, atomic). No-op for an empty list. */
export async function runBatch(db: Db, statements: BatchItem<"sqlite">[]): Promise<void> {
  if (statements.length === 0) return;
  await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}

/**
 * `column IN (ids)` with the whole list bound as ONE JSON parameter (SQLite json_each),
 * so long id lists don't hit the 100-parameter limit.
 */
export function inIds(column: SQLiteColumn, ids: readonly (string | number)[]): SQL {
  return sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;
}

const dialect = new SQLiteAsyncDialect();

/**
 * Runs raw SQL statements as ONE D1 batch (atomic) straight on the D1 client.
 * Needed because drizzle cannot put a parameterized `db.run(sql)` into `db.batch`.
 * Returns D1's per-statement results (meta.changes = rows changed).
 */
export async function rawBatch(db: Db, statements: readonly SQL[]): Promise<D1Result[]> {
  if (statements.length === 0) return [];
  const d1 = db.$client as D1Database;
  const prepared = statements.map((s) => {
    const q = dialect.sqlToQuery(s);
    if (q.params.length > D1_MAX_PARAMS) throw new Error(`Too many SQL params (${q.params.length}): ${q.sql.slice(0, 60)}`);
    return d1.prepare(q.sql).bind(...q.params);
  });
  return d1.batch(prepared);
}

/** `(v1, v2…), (…)` for `INSERT … SELECT * FROM (VALUES …)`. */
export function valuesList(rows: readonly (readonly unknown[])[]): SQL {
  return sql.join(
    rows.map((r) => sql`(${sql.join(r.map((v) => sql`${v}`), sql`, `)})`),
    sql`, `,
  );
}
