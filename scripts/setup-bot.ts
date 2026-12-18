// Bot setup via the Telegram Bot API (run once and after changes):
//   1) setWebhook with secret_token  2) commands, name and descriptions for uk + default (English)
//   3) menu button that opens the Mini App.
// Telegram shows the uk version to people whose Telegram is in Ukrainian and the default one to everyone else.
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

/** `optional`: a failure is reported but does not stop the script (setMyName has a strict hourly limit). */
async function call(method: string, body: unknown, label = method, opts: { optional?: boolean } = {}): Promise<void> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as { ok: boolean; description?: string };
  // Never print the token: only the method name and Telegram's answer.
  if (!json.ok) {
    console.error(`${opts.optional ? "⚠️" : "❌"} ${label}: ${json.description ?? res.status}`);
    if (!opts.optional) process.exit(1);
    return;
  }
  console.log(`✅ ${label}`);
}

await call("setWebhook", {
  url: `${publicUrl}/bot/webhook`,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
  drop_pending_updates: true,
});

// language_code "uk" → Ukrainian; no language_code → the default for every other language (English).
const langs = [
  { lang: "uk", code: { language_code: "uk" } },
  { lang: "en", code: {} },
] as const;

for (const { lang, code } of langs) {
  await call("setMyCommands", { commands: botCommands(lang, mode), ...code }, `setMyCommands (${lang})`);
  // The BotFather texts in docs/03-brand.md §2 describe the demo; a real salon sets its own in BotFather (README).
  if (mode === "demo") {
    await call("setMyName", { name: t(lang, "bot.name"), ...code }, `setMyName (${lang})`, { optional: true });
    await call("setMyShortDescription", { short_description: t(lang, "bot.about"), ...code }, `setMyShortDescription (${lang})`);
    await call("setMyDescription", { description: t(lang, "bot.description"), ...code }, `setMyDescription (${lang})`);
  }
}

await call("setChatMenuButton", {
  menu_button: { type: "web_app", text: t("uk", "menu.button"), web_app: { url: `${publicUrl}/` } },
});

console.log(`\nГотово (${mode}). Webhook: ${publicUrl}/bot/webhook`);
