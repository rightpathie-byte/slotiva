// Worker bindings and settings (docs/06-architecture.md §12) + small helpers built on them.

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Soft per-user limits (08-quality §3.4, wrangler.jsonc "ratelimits"): approximate, per Cloudflare location. */
  /** Bookings: create / reschedule / cancel — 10 / 60 s. */
  RL_WRITE: RateLimit;
  /** Slots and availability — 60 / 60 s. */
  RL_READ: RateLimit;
  /** /api/admin/* — 120 / 60 s. */
  RL_ADMIN: RateLimit;

  // vars (wrangler.jsonc)
  MODE: "demo" | "production";
  PUBLIC_URL: string;
  BOT_USERNAME: string;
  DEFAULT_TIMEZONE: string;
  INITIAL_ADMIN_IDS: string;
  PAYMENT_PROVIDER: string;
  /** Secret (the repository is public): JSON `[{label, url}]` for «Хочу такого бота». */
  CONTACT_LINKS?: string;
  /** Cloudflare account id, for the D1 usage in the developer's report. */
  CF_ACCOUNT_ID?: string;
  /** Demo: the one spreadsheet all sandboxes export to, names hidden (decision 34). Empty = no export. */
  DEMO_SHEET_ID?: string;
  /** Tests only: fake Telegram server. Empty = https://api.telegram.org. */
  TELEGRAM_API_ROOT: string;

  // secrets (.dev.vars / `wrangler secret put`)
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  /** plata by mono X-Token (a test one in the demo). Without it bookings with prepayment are refused. */
  MONO_TOKEN?: string;
  /** HMAC key of the "Add to calendar" links (.ics). Without it the links are not offered. */
  LINK_SECRET?: string;
  /** Google service account: the whole JSON key file, or only its private_key (then the e-mail goes separately). */
  GOOGLE_SA_KEY?: string;
  GOOGLE_SA_EMAIL?: string;
  /** Who gets the daily report (F-D6). A secret, because the repository is public. Empty = no report. */
  DEV_TELEGRAM_ID?: string;
  /** Cloudflare API token «Account Analytics: Read». Without it the report has no D1 usage. */
  CF_ANALYTICS_TOKEN?: string;
}

/** Mini App address; `path` is a hash route such as "/my". */
export function webAppUrl(env: Pick<Env, "PUBLIC_URL">, path = "/"): string {
  const base = env.PUBLIC_URL.replace(/\/+$/, "");
  return path === "/" ? `${base}/` : `${base}/#${path}`;
}

/** t.me link that opens the bot with a /start payload. */
export function botStartLink(env: Pick<Env, "BOT_USERNAME">, payload?: string): string {
  const base = `https://t.me/${env.BOT_USERNAME}`;
  return payload ? `${base}?start=${encodeURIComponent(payload)}` : base;
}
