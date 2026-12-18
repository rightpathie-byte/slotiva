// Per-user request limits on top of the Workers Rate Limiting binding (08-quality §3.4). The binding is approximate
// and per Cloudflare location — a soft guard against floods, not an exact quota.
import type { MiddlewareHandler } from "hono";
import type { Env } from "../env";
import type { AppEnv } from "./context";
import { fail } from "./errors";

/** `demo`: the demo switch counts apart, so that trying niches never blocks a booking (DM-10). */
export type LimitKind = "write" | "read" | "admin" | "screen" | "demo";

const BINDING = { write: "RL_WRITE", read: "RL_READ", admin: "RL_ADMIN", screen: "RL_ADMIN", demo: "RL_WRITE" } as const satisfies Record<LimitKind, keyof Env>;

/** 429 RATE_LIMITED once the user goes over the limit of `kind`. Runs after authenticate (needs the tg id). */
export function rateLimit(kind: LimitKind): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const binding = c.env[BINDING[kind]] as RateLimit | undefined;
    if (binding) {
      const { success } = await binding.limit({ key: `${kind}:${c.var.ctx.user.tgId}` });
      if (!success) fail("RATE_LIMITED");
    }
    await next();
  };
}
