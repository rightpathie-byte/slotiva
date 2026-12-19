// MSG-VISITOR (F-D7, demo only): tells the developer that a new person opened the demo. Nothing about who it is:
// no name, username, id or photo — only the link's label, the language and how many there are.
import { dayRangeUtc, localDate } from "../core/time";
import type { Db } from "../db/client";
import { countUsers, getUser } from "../db/repos/users";
import type { User } from "../db/schema";
import type { Env } from "../env";
import { t } from "../texts/i18n";
import { botApi } from "./notify";
import { sendMessage } from "./send";

/** Above this many new people in a day only the 09:00 report counts them: a crowd must not flood the developer. */
export const MAX_VISITOR_MESSAGES = 50;

/** The label of `?start=from_<label>` / `?startapp=from_<label>`: which site the link stands on. Anything else → null. */
export function sourceOf(payload: string | null | undefined): string | null {
  return /^from_([a-z0-9-]{1,24})$/i.exec(payload ?? "")?.[1]?.toLowerCase() ?? null;
}

export async function tellNewVisitor(env: Env, db: Db, visitor: Pick<User, "tgId" | "lang">, source: string | null, now: number): Promise<void> {
  const dev = Number(env.DEV_TELEGRAM_ID);
  if (env.MODE !== "demo" || !Number.isSafeInteger(dev) || dev <= 0 || visitor.tgId === dev) return;
  const dayStart = dayRangeUtc(localDate(now, env.DEFAULT_TIMEZONE), env.DEFAULT_TIMEZONE).from;
  const [n, reader] = await Promise.all([countUsers(db, dayStart), getUser(db, dev)]);
  if (n.today > MAX_VISITOR_MESSAGES) return;
  const lang = reader?.lang ?? "uk";
  const lines = [
    t(lang, "msg.visitor.title"),
    source ? t(lang, "msg.visitor.source", { source }) : t(lang, "msg.visitor.no-source"),
    t(lang, visitor.lang === "uk" ? "msg.visitor.lang-uk" : "msg.visitor.lang-en"),
    t(lang, "msg.visitor.count", { today: n.today, total: n.total }),
  ];
  if (n.today === MAX_VISITOR_MESSAGES) lines.push(t(lang, "msg.visitor.last"));
  await sendMessage({ api: botApi(env), db }, dev, lines.join("\n"));
}
