// Verification of Telegram Mini App initData.
// Official scheme: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
//   secret_key       = HMAC_SHA256(key = "WebAppData", data = bot_token)
//   data_check_string = all fields except `hash`, sorted by key, "key=value" joined with "\n"
//   valid if hex(HMAC_SHA256(key = secret_key, data = data_check_string)) == hash
import { hmacSha256, safeEqual, toHex } from "../core/crypto";

export const INIT_DATA_MAX_AGE_SEC = 24 * 60 * 60;

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export type InitDataResult =
  | { ok: true; user: TelegramWebAppUser; authDate: number; startParam: string | null }
  | { ok: false; reason: "missing_hash" | "bad_hash" | "expired" | "no_user" };

export async function verifyInitData(
  initData: string,
  botToken: string,
  nowSec: number,
  maxAgeSec = INIT_DATA_MAX_AGE_SEC,
): Promise<InitDataResult> {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "missing_hash" };
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = await hmacSha256("WebAppData", botToken);
  const expected = toHex(await hmacSha256(secretKey, dataCheckString));
  if (!safeEqual(expected, hash.toLowerCase())) return { ok: false, reason: "bad_hash" };

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || nowSec - authDate > maxAgeSec) return { ok: false, reason: "expired" };

  const userRaw = params.get("user");
  if (!userRaw) return { ok: false, reason: "no_user" };
  const user = JSON.parse(userRaw) as TelegramWebAppUser;
  if (typeof user.id !== "number") return { ok: false, reason: "no_user" };

  return { ok: true, user, authDate, startParam: params.get("start_param") };
}
