// Bot setup via the Telegram Bot API (run once and after changes):
//   1) setWebhook with secret_token  2) setMyCommands uk/en  3) menu button that opens the Mini App.
// Reads BOT_TOKEN, WEBHOOK_SECRET, PUBLIC_URL from .dev.vars; MODE from wrangler.jsonc vars. Run: npm run setup:bot
import { existsSync, readFileSync } from "node:fs";
import { botCommands, t } from "../src/texts/i18n";

if (existsSync(".dev.vars")) process.loadEnvFile(".dev.vars");

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`❌ ${name} не заповнено у .dev.vars`);
    process.exit(1);
  }
  return value;
}

const token = required("BOT_TOKEN");
const secret = required("WEBHOOK_SECRET");
const publicUrl = required("PUBLIC_URL").replace(/\/+$/, "");
if (!publicUrl.startsWith("https://")) {
  console.error("❌ PUBLIC_URL має починатися з https://");
  process.exit(1);
}

const mode: "demo" | "production" = /"MODE"\s*:\s*"production"/.test(readFileSync("wrangler.jsonc", "utf8")) ? "production" : "demo";

async function call(method: string, body: unknown): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; description?: string };
  // Never print the token: only the method name and Telegram's answer.
  if (!json.ok) {
    console.error(`❌ ${method}: ${json.description ?? res.status}`);
    process.exit(1);
  }
  console.log(`✅ ${method}`);
}

await call("setWebhook", {
  url: `${publicUrl}/bot/webhook`,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: true,
});

// uk for Ukrainian clients, en for everyone else (docs/02-prd.md) — so the default list is English.
await call("setMyCommands", { commands: botCommands("uk", mode), language_code: "uk" });
await call("setMyCommands", { commands: botCommands("en", mode) });

await call("setChatMenuButton", {
  menu_button: { type: "web_app", text: t("uk", "menu.button"), web_app: { url: `${publicUrl}/` } },
});

console.log(`\nГотово (${mode}). Webhook: ${publicUrl}/bot/webhook`);
