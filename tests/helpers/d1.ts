// A small D1 stand-in over node:sqlite (the same SQLite engine as D1) for tests of the db/ layer (from RPath):
// all migrations are applied to an in-memory database, and drizzle talks to it through the D1 API it uses
// (prepare → bind → all / raw / run / first, and batch). Only what drizzle-orm/d1 calls is implemented.
//
// + Written-rows counter (for DM-06). D1 bills every changed row AND every index entry it touches, so a
//   statement that changes N rows and K indexes (incl. the automatic ones for text PK / UNIQUE) is counted as
//   N × (1 + K). An UPDATE changes only the indexes over the columns it sets.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { getDb, type Db } from "../../src/db/client";

const WRITE_RE = /^\s*(?:insert(?:\s+or\s+\w+)?\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+["`]?(\w+)/i;

export interface WriteCounter {
  /** Total rows written, index entries included. */
  total: number;
  /** Per table. */
  byTable: Record<string, number>;
}

class Statement {
  constructor(
    private readonly t: Harness,
    readonly sql: string,
    private readonly params: SQLInputValue[] = [],
  ) {}

  bind(...params: unknown[]): Statement {
    // Real D1 refuses a statement with more than 100 bound parameters ("too many SQL variables"); node:sqlite and
    // the local wrangler don't — so the limit is checked here, or a big insert passes tests and fails in production.
    if (params.length > 100) throw new Error(`D1: too many SQL variables (${params.length} > 100): ${this.sql.slice(0, 60)}`);
    return new Statement(
      this.t,
      this.sql,
      params.map((p) => (typeof p === "boolean" ? Number(p) : p === undefined ? null : p)) as SQLInputValue[],
    );
  }

  /** Runs once; returns rows (if the statement yields any) and the number of changed rows. */
  exec(arrays = false): { rows: Record<string, unknown>[]; changes: number } {
    const s = this.t.sqlite.prepare(this.sql);
    if (arrays) s.setReturnArrays(true);
    const before = this.t.totalChanges();
    const rows = s.columns().length > 0 ? (s.all(...this.params) as Record<string, unknown>[]) : (s.run(...this.params), []);
    const changes = this.t.totalChanges() - before;
    this.t.countWrite(this.sql, changes);
    return { rows, changes };
  }

  async all() {
    const r = this.exec();
    return { results: r.rows, success: true, meta: { changes: r.changes } };
  }

  async raw() {
    // Arrays, not objects: joined tables may have columns with the same name.
    return this.exec(true).rows as unknown as unknown[][];
  }

  async run() {
    const r = this.exec();
    return { results: r.rows, success: true, meta: { changes: r.changes, last_row_id: 0 } };
  }

  async first() {
    return this.exec().rows[0] ?? null;
  }
}

class Harness {
  readonly sqlite = new DatabaseSync(":memory:");
  readonly written: WriteCounter = { total: 0, byTable: {} };
  private readonly indexes = new Map<string, { onInsert: boolean; columns: string[]; where: string }[]>();
  private readonly changesStmt;

  constructor() {
    this.sqlite.exec("PRAGMA foreign_keys = ON"); // D1 enforces foreign keys
    const dir = join(__dirname, "../../migrations");
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
      for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) this.sqlite.exec(stmt);
    }
    this.changesStmt = this.sqlite.prepare("select total_changes() as n");
  }

  totalChanges(): number {
    return Number((this.changesStmt.get() as { n: number }).n);
  }

  /**
   * D1 bills an index only when the write changes it: an UPDATE — the indexes over its SET columns (or, for a partial
   * index, over the columns of its condition); an INSERT or DELETE — all of them except the one a new row never fits.
   */
  private touchedIndexes(table: string, sql: string): number {
    let list = this.indexes.get(table);
    if (!list) {
      const rows = this.sqlite.prepare(`select l.name, l.partial, m.sql from pragma_index_list('${table}') l left join sqlite_master m on m.name = l.name`).all() as { name: string; partial: number; sql: string | null }[];
      list = rows.map((r) => ({
        // A new payment has no refund yet; an ordinary booking has no group.
        onInsert: r.name !== "payments_refund_idx" && r.name !== "bookings_group_idx",
        columns: (this.sqlite.prepare(`select name from pragma_index_info('${r.name}')`).all() as { name: string }[]).map((c) => c.name),
        where: /\bwhere\b([\s\S]*)$/i.exec(r.sql ?? "")?.[1] ?? "",
      }));
      this.indexes.set(table, list);
    }
    const set = /^\s*update\s+\S+\s+set\s+([\s\S]*?)(?:\bwhere\b|$)/i.exec(sql)?.[1];
    if (set === undefined) return list.filter((i) => i.onInsert).length;
    const changed = [...set.matchAll(/(?:^|,)\s*"?(\w+)"?\s*=/g)].map((m) => m[1]!);
    return list.filter((i) => changed.some((c) => i.columns.includes(c) || new RegExp(`\\b${c}\\b`).test(i.where))).length;
  }

  countWrite(sql: string, changes: number): void {
    if (changes <= 0) return;
    const table = WRITE_RE.exec(sql)?.[1];
    if (!table) return;
    const k = this.touchedIndexes(table, sql);
    const rows = changes * (1 + k);
    this.written.total += rows;
    this.written.byTable[table] = (this.written.byTable[table] ?? 0) + rows;
  }
}

export interface TestDb {
  db: Db;
  sqlite: DatabaseSync;
  /** The raw D1 stand-in, for code that takes `env.DB` (the bot, the API app). */
  d1: D1Database;
  /** Rows written so far (index entries included). */
  written: WriteCounter;
  /** Zeroes the counter (e.g. after test setup). */
  resetWritten(): void;
}

export function createTestDb(): TestDb {
  const h = new Harness();
  const d1 = {
    prepare: (sql: string) => new Statement(h, sql),
    // D1 runs a batch as one transaction.
    batch: async (stmts: Statement[]) => {
      const saved = { total: h.written.total, byTable: { ...h.written.byTable } };
      h.sqlite.exec("BEGIN");
      try {
        const out = stmts.map((s) => {
          const r = s.exec();
          return { results: r.rows, success: true, meta: { changes: r.changes } };
        });
        h.sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        h.sqlite.exec("ROLLBACK");
        h.written.total = saved.total; // rolled back = nothing written
        for (const k of Object.keys(h.written.byTable)) delete h.written.byTable[k];
        Object.assign(h.written.byTable, saved.byTable);
        throw e;
      }
    },
  };
  return {
    db: getDb(d1 as unknown as Parameters<typeof getDb>[0]),
    sqlite: h.sqlite,
    d1: d1 as unknown as D1Database,
    written: h.written,
    resetWritten() {
      h.written.total = 0;
      for (const k of Object.keys(h.written.byTable)) delete h.written.byTable[k];
    },
  };
}
