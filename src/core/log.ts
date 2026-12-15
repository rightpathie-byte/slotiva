// Error log for Workers Logs (observability in wrangler.jsonc). One structured object per error, so the
// dashboard can filter by source / kind / userId. Never logs tokens, initData or the user's own texts.

export type ErrorSource = "bot" | "api" | "pay" | "ics" | "cron" | "worker";

export interface ErrorContext {
  /** Telegram id of the user the error happened for (not personal text). */
  userId?: number;
  /** "GET /api/slots" (no query string), "message", "callback_query", "reminder"… */
  kind?: string;
  jobId?: string;
  attempt?: number;
  /** Also returned to the client with INTERNAL, to find the log line (E18). */
  requestId?: string;
}

export interface ErrorRecord extends ErrorContext {
  level: "error";
  source: ErrorSource;
  error: string;
  message: string;
  stack?: string;
}

const MAX_MESSAGE = 300;
const STACK_LINES = 6;

/** Bot tokens ("123456:AA…") and initData hashes, wherever they show up in a message. */
function redact(s: string): string {
  return s.replace(/\d{5,}:[\w-]{20,}/g, "<token>").replace(/hash=[0-9a-f]{20,}/gi, "hash=<redacted>");
}

/** A grammY / Bot API error: method + Telegram's description, nothing from the request body. */
function describe(err: unknown): { name: string; message: string; stack?: string } {
  if (err instanceof Error) {
    const e = err as Error & { description?: string; method?: string; error_code?: number };
    // JSON parse errors quote the input — which may be the user's text.
    if (err.name === "SyntaxError") return { name: err.name, message: "invalid JSON" };
    const message = e.description !== undefined ? `${e.method ?? "api"}: ${e.error_code ?? ""} ${e.description}` : err.message;
    return { name: err.name, message, stack: err.stack };
  }
  return { name: "NonError", message: typeof err === "string" ? err : "unknown error" };
}

/** The object written to the log (pure — tested). */
export function errorRecord(source: ErrorSource, err: unknown, context: ErrorContext = {}): ErrorRecord {
  const d = describe(err);
  const stack = d.stack
    ?.split("\n")
    .slice(1, STACK_LINES + 1)
    .map((l) => l.trim())
    .join(" | ");
  return {
    level: "error",
    source,
    error: d.name,
    message: redact(d.message).slice(0, MAX_MESSAGE),
    ...(stack ? { stack: redact(stack) } : {}),
    ...context,
  };
}

/** Errors logged since the last takeErrors, in this isolate (scheduler/errors.ts saves them for the daily report). */
let unsaved = 0;

export function takeErrors(): number {
  const n = unsaved;
  unsaved = 0;
  return n;
}

export function returnErrors(n: number): void {
  unsaved += n;
}

/** Writes one error to Workers Logs (Observability → Logs in the Cloudflare dashboard). */
export function logError(source: ErrorSource, err: unknown, context: ErrorContext = {}): void {
  unsaved++;
  console.error(errorRecord(source, err, context));
}
