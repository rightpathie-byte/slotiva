// How much of D1's free daily limits the account has used — Cloudflare's GraphQL Analytics API. The limits are per
// account and per UTC day. Needs a token with «Account Analytics: Read» only.
import { logError } from "../core/log";
import type { Env } from "../env";

const API_URL = "https://api.cloudflare.com/client/v4/graphql";
const TIMEOUT_MS = 8000;

/** Free plan, per UTC day. */
export const D1_ROWS_WRITTEN = 100_000;
export const D1_ROWS_READ = 5_000_000;

const QUERY = `query D1Usage($account: string!, $day: Date) {
  viewer { accounts(filter: { accountTag: $account }) {
    d1AnalyticsAdaptiveGroups(limit: 1, filter: { date_geq: $day, date_leq: $day }) { sum { rowsRead rowsWritten } }
  } }
}`;

export interface D1Usage {
  read: number;
  written: number;
}

interface Answer {
  data?: { viewer?: { accounts?: { d1AnalyticsAdaptiveGroups?: { sum?: { rowsRead?: number; rowsWritten?: number } }[] }[] } } | null;
  errors?: { message?: string }[] | null;
}

/** `day`: "YYYY-MM-DD" in UTC. "off" = no token; null = Cloudflare did not answer properly. */
export async function d1Usage(env: Pick<Env, "CF_ACCOUNT_ID" | "CF_ANALYTICS_TOKEN">, day: string): Promise<D1Usage | "off" | null> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return "off";
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { account: env.CF_ACCOUNT_ID, day } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Cloudflare analytics: HTTP ${res.status}`);
    const body = (await res.json()) as Answer;
    const account = body.data?.viewer?.accounts?.[0];
    if (body.errors?.length || !account) throw new Error(`Cloudflare analytics: ${body.errors?.[0]?.message ?? "no account in the answer"}`);
    const sum = account.d1AnalyticsAdaptiveGroups?.[0]?.sum; // no rows = nothing was used that day
    return { read: sum?.rowsRead ?? 0, written: sum?.rowsWritten ?? 0 };
  } catch (e) {
    logError("cron", e, { kind: "d1Usage" });
    return null;
  }
}
