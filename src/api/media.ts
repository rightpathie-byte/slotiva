// GET /media/tg/:fileId — a master's photo or the salon's cover, kept by Telegram (06-architecture §7.6). Telegram's own file address
// contains the bot token, so the Worker fetches the picture itself and the address never leaves it, logs included.
import type { Handler } from "hono";
import { logError } from "../core/log";
import { getDb } from "../db/client";
import { hasMasterPhoto } from "../db/repos/catalogEdit";
import { findProductionTenant } from "../db/repos/tenants";
import type { Env } from "../env";

const DAYS_30 = 30 * 24 * 60 * 60;
const FILE_ID = /^[\w-]{10,200}$/;

const edgeCache = (): Cache | null => (typeof caches === "undefined" ? null : ((caches as unknown as { default?: Cache }).default ?? null));

async function fromTelegram(env: Env, fileId: string): Promise<Response | null> {
  const root = env.TELEGRAM_API_ROOT || "https://api.telegram.org";
  try {
    const info = await fetch(`${root}/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`);
    const path = ((await info.json()) as { result?: { file_path?: string } }).result?.file_path;
    if (!info.ok || !path) return null;
    const file = await fetch(`${root}/file/bot${env.BOT_TOKEN}/${path}`);
    return file.ok ? file : null;
  } catch {
    return null; // the error text may hold the address
  }
}

export const telegramPhoto: Handler<{ Bindings: Env }> = async (c) => {
  const fileId = c.req.param("fileId") ?? "";
  if (c.env.MODE !== "production" || !FILE_ID.test(fileId)) return c.text("not found", 404);
  const cache = edgeCache();
  const key = new URL(c.req.url).origin + `/media/tg/${fileId}`;
  const hit = await cache?.match(key);
  if (hit) return hit;
  // Only the cover and the masters' photos of this salon: the address must not open other files people send to the bot.
  const db = getDb(c.env.DB);
  const salon = await findProductionTenant(db);
  const photo = `tg:${fileId}`;
  if (!salon || (salon.cover !== photo && !(await hasMasterPhoto(db, salon.id, photo)))) return c.text("not found", 404);
  const file = await fromTelegram(c.env, fileId);
  if (!file) {
    logError("worker", new Error("Telegram did not give a photo"), { kind: "GET /media/tg" });
    return c.text("unavailable", 502, { "Cache-Control": "no-store" });
  }
  // Telegram keeps every photo as JPEG, but sends it as a nameless file.
  const res = new Response(file.body, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": `public, max-age=${DAYS_30}, immutable`, "X-Content-Type-Options": "nosniff" },
  });
  if (cache) c.executionCtx.waitUntil(cache.put(key, res.clone()).catch(() => undefined));
  return res;
};
