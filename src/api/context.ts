// What every /api handler gets from the auth middleware (06-architecture §7.1).
import type { SalonSettings } from "../../shared/types";
import type { DataSource } from "../data/source";
import type { Db } from "../db/client";
import type { Tenant, User } from "../db/schema";
import type { Env } from "../env";
import type { TelegramWebAppUser } from "./initData";

export interface Roles {
  admin: boolean;
  /** The master this user is (role=master), or null. */
  masterId: string | null;
}

export interface ApiCtx {
  /** From the VERIFIED initData only — never from the request body. */
  tgUser: TelegramWebAppUser;
  user: User;
  tenant: Tenant;
  settings: SalonSettings;
  roles: Roles;
  db: Db;
  source: DataSource;
  /** One moment for the whole request, UTC ms. */
  now: number;
}

export type AppEnv = { Bindings: Env; Variables: { ctx: ApiCtx } };

/** Request time. Tests replace `clock.now` to run at a fixed moment. */
export const clock = { now: (): number => Date.now() };
