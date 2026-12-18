// Production: creates the customer's salon in D1 (docs/06-architecture.md §4). Run once, after the migrations:
//   npm run init-tenant              → the database on Cloudflare
//   npm run init-tenant -- --local   → the local database of `npm run dev`
// Asks everything in the terminal. Any answer can be given as a flag instead: --preset --name --address --phone
// --admins --lang --timezone; --yes skips the final question; --config <file> reads another wrangler config.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import type { AnyD1Database } from "drizzle-orm/d1";
import { getPlatformProxy, unstable_readConfig } from "wrangler";
import { TIMEZONES } from "../shared/constants";
import { createSalon, newSalonSchema, type NewSalon } from "../src/data/newSalon";
import { getDb } from "../src/db/client";
import { PRESET_LIST } from "../src/presets";

const text = { type: "string" } as const;
const { values: flags } = parseArgs({
  options: {
    preset: text, name: text, address: text, phone: text, admins: text, lang: text, timezone: text,
    config: { type: "string", default: "wrangler.jsonc" },
    local: { type: "boolean", default: false },
    yes: { type: "boolean", default: false },
  },
});

class Stop extends Error {}

const config = unstable_readConfig({ config: flags.config });
const d1 = config.d1_databases.find((d) => d.binding === "DB");

// Lines are read as a stream, not with rl.question(): several answers pasted at once are not lost.
const rl = createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
async function answer(question: string): Promise<string> {
  process.stdout.write(`${question}: `);
  const line = await lines.next();
  if (line.done) throw new Stop("Відповіді закінчилися. Нічого не створено.");
  return line.value.trim();
}

/** The flag, or the answer typed in the terminal; asks again until `parse` accepts it. */
async function ask<K extends keyof NewSalon>(key: K, question: string, parse: (raw: string) => unknown, hint: string): Promise<NewSalon[K]> {
  const flag = flags[key];
  for (;;) {
    const raw = flag?.trim() ?? (await answer(question));
    const res = newSalonSchema.shape[key].safeParse(parse(raw));
    if (res.success) return res.data as NewSalon[K];
    console.log(`❌ ${hint}`);
    if (flag !== undefined) throw new Stop(`Виправте --${key} і запустіть ще раз.`);
  }
}

async function main(): Promise<void> {
  if (!d1?.database_id) throw new Stop(`У ${flags.config} немає бази D1 з binding "DB" і database_id.`);
  if (config.vars.MODE !== "production") throw new Stop(`У ${flags.config} стоїть MODE="${String(config.vars.MODE)}". Салон створюється лише для MODE="production".`);

  const where = flags.local ? "на цьому комп'ютері" : "на Cloudflare";
  console.log(`База: ${d1.database_name ?? d1.database_id} (${where})\n`);

  const niches = PRESET_LIST.map((p, i) => `  ${i + 1} — ${p.id}: ${p.tagline.uk}`).join("\n");
  const salon: NewSalon = {
    preset: await ask("preset", `Ніша:\n${niches}\nНомер`, (s) => PRESET_LIST[Number(s) - 1]?.id ?? s, "Введіть номер зі списку."),
    name: await ask("name", "Назва салону", (s) => s, "Від 1 до 60 символів."),
    address: await ask("address", "Адреса (Enter — пропустити)", (s) => s, "Не більше 160 символів."),
    phone: await ask("phone", "Телефон (Enter — пропустити)", (s) => s, "Наприклад, 067 123 45 67."),
    admins: await ask("admins", "Telegram ID адміністраторів через кому (свій ID покаже @userinfobot)", (s) => s.split(",").map((x) => Number(x.trim())), "Лише числа через кому, без @."),
    lang: await ask("lang", "Основна мова, uk або en (Enter — uk)", (s) => s || "uk", "uk або en."),
    timezone: await ask("timezone", `Часовий пояс (Enter — ${config.vars.DEFAULT_TIMEZONE})`, (s) => s || config.vars.DEFAULT_TIMEZONE, `Один із: ${TIMEZONES.join(", ")}.`),
  };

  console.log(`\nСтворюю: «${salon.name}», ніша ${salon.preset}, адміністраторів: ${new Set(salon.admins).size}, база ${where}.`);
  if (!flags.yes && !/^(так|т|yes|y)$/i.test(await answer("Усе правильно? (так/ні)"))) throw new Stop("Скасовано, нічого не створено.");

  // A config with the database only: nothing else of the Worker is started.
  mkdirSync(".wrangler", { recursive: true });
  const configPath = ".wrangler/init-tenant.json";
  const { binding, database_id, database_name } = d1;
  writeFileSync(configPath, JSON.stringify({ name: config.name, account_id: config.account_id, compatibility_date: config.compatibility_date, d1_databases: [{ binding, database_id, database_name, remote: !flags.local }] }));
  const proxy = await getPlatformProxy<{ DB: AnyD1Database }>({ configPath, remoteBindings: !flags.local, persist: { path: ".wrangler/state/v3" } });
  try {
    const { created, tenant } = await createSalon(getDb(proxy.env.DB), salon, Date.now());
    if (!created) throw new Stop(`У цій базі вже є салон «${tenant.name}». Нічого не змінено.`);
    console.log(`✅ Салон «${tenant.name}» створено.`);
    console.log("Далі: адміністратор натискає /start у боті, замінює приклади майстрів на справжніх і перевіряє ціни.");
  } finally {
    await proxy.dispose();
    rmSync(configPath, { force: true });
  }
}

try {
  await main();
} catch (e) {
  const chain = e instanceof Error ? `${e.message} ${e.cause instanceof Error ? e.cause.message : ""}` : String(e);
  if (e instanceof Stop) console.error(`❌ ${e.message}`);
  else if (chain.includes("no such table")) console.error(`❌ У базі немає таблиць. Спершу: npm run db:migrate:${flags.local ? "local" : "remote"}`);
  else console.error("❌ Не вдалося створити салон:", e);
  process.exitCode = 1;
} finally {
  rl.close();
}
