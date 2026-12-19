// What every bot handler gets: env, D1, request time, the user row and the user's language.
import type { Context } from "grammy";
import { clock } from "../api/context";
import type { Db } from "../db/client";
import { getUser, setBotBlocked, syncUser } from "../db/repos/users";
import type { Tenant, User } from "../db/schema";
import { tenantForUser } from "../data/tenant";
import type { Env } from "../env";
import { langFromTelegram, type Lang } from "../texts/i18n";
import { sourceOf, tellNewVisitor } from "./visitor";
import { sendMessage, type SendDeps, type SendResult } from "./send";

export interface BotDeps {
  env: Env;
  db: Db;
  now: number;
  /** Tests replace it to skip real 429 waits. */
  sleep?: SendDeps["sleep"];
  /** Runs work after the answer to Telegram (waitUntil). */
  later?: (task: Promise<unknown>) => Promise<void>;
}

export interface BotState {
  deps: BotDeps;
  user: User;
  /** The users row did not exist before this update → MSG-START, otherwise MSG-START-BACK. */
  isNewUser: boolean;
  /** The user's own choice (/lang, Mini App profile) or, for a new user, Telegram's language. */
  lang: Lang;
}

export type BotContext = Context & { state: BotState };

/** Loads (or creates) the users row; un-blocks a user who wrote to the bot again (E11). */
export async function loadState(ctx: Context, deps: BotDeps): Promise<BotState | null> {
  const from = ctx.from;
  if (!from || from.is_bot || ctx.chat?.type !== "private") return null; // groups and channels are ignored
  const existing = await getUser(deps.db, from.id);
  let isNewUser = false;
  const user = await syncUser(
    deps.db,
    {
      tgId: from.id,
      firstName: from.first_name.slice(0, 64),
      lastName: from.last_name?.slice(0, 64) ?? null,
      username: from.username?.slice(0, 64) ?? null,
      lang: langFromTelegram(from.language_code),
    },
    existing,
    deps.now,
    () => (isNewUser = true),
  );
  if (isNewUser) {
    const source = sourceOf(/^\/start(?:@\w+)?\s+(\S+)$/.exec(ctx.message?.text ?? "")?.[1]);
    await deps.later?.(tellNewVisitor(deps.env, deps.db, user, source, deps.now));
  }
  if (user.botBlocked) {
    await setBotBlocked(deps.db, user.tgId, false);
    user.botBlocked = false;
  }
  return { deps, user, isNewUser: existing === null, lang: user.lang };
}

/** The user's salon (demo: their sandbox, created on first contact — F-D1). */
export function tenantOf(ctx: BotContext): Promise<Tenant> {
  const { deps, user } = ctx.state;
  return tenantForUser(deps.db, deps.env, user, deps.now);
}

/** Reply in the current chat through bot/send.ts. */
export function reply(ctx: BotContext, text: string, options?: Parameters<typeof sendMessage>[3]): Promise<SendResult> {
  const { db, sleep } = ctx.state.deps;
  return sendMessage({ api: ctx.api, db, sleep }, ctx.state.user.tgId, text, options);
}

export { clock };
