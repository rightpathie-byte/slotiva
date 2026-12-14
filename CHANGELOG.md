# Changelog

## Етап 1 — Каркас і перший деплой (2026-12-14)

**Зроблено**
- Каркас проєкту: `package.json`, TypeScript strict (`noUncheckedIndexedAccess`), Vitest, Drizzle-конфіг, `wrangler.jsonc` (assets + `run_worker_first`, один cron `* * * * *`, D1 `slotiva-db`, observability, `account_id` окремого акаунта).
- Worker на Hono: `POST /bot/webhook` з перевіркою `X-Telegram-Bot-Api-Secret-Token` (`safeEqual`), помилки бота → лог + 200; порожній `scheduled()`.
- Бот grammY: `/start` → MSG-START (uk/en, мова з Telegram: uk → українська, інакше англійська) з кнопкою «📅 Записатися», що відкриває Mini App.
- Mini App: Vite + React 19 + Tailwind 4, токени теми Пудра (світла/темна), шрифти Cormorant Garamond + Manrope, `ready()`/`expand()`, фарбування шапки, фону, нижньої панелі й MainButton; перемикання на `themeChanged`.
- `scripts/setup-bot.ts` (setWebhook із secret_token, setMyCommands uk/en, кнопка меню), CI (typecheck, test, build, audit, gitleaks).
- `src/core/crypto.ts`, `src/core/log.ts` — з RPath.

**Рішення**
- `{salon_name}` у MSG-START поки «Slotiva» — бази ще немає (етап 2).
- Заглушка Mini App показує Name і About бота з `03-brand.md` §2 (тексти з документа).
- Список команд за замовчуванням — англійський, українська — для `language_code=uk` (правило мови з `02-prd.md`).
- `npm audit` у CI — лише production-залежності, рівень high: 4 moderate-вразливості лише в dev-інструменті `drizzle-kit` (через старий esbuild), у Worker не потрапляють.
- Публічний репозиторій: ім'я власника в `CLAUDE.md` і `docs/` замінено на «автор», локальні шляхи прибрано (рішення 41).
- npm 12 блокує install-скрипти: дозволено лише `esbuild` і `workerd` (`allowScripts` у `package.json`).

**Rate Limiting binding на Free-плані**
- Документація Cloudflare (сторінка Rate Limiting, ред. 2026-11-12; Pricing, ред. 2026-12-08; Limits, ред. 2026-11-25) **не каже прямо**, чи binding доступний на Free-плані, і не вказує ціни. Обмеження на платний план там теж не згадується.
- Факти зі сторінки: конфіг `ratelimits: [{ name, namespace_id: "<ціле як рядок>", simple: { limit, period: 10 | 60 } }]`, Wrangler ≥ 4.36; ліміти **приблизні й окремі для кожної локації Cloudflare**, лічильники синхронізуються з затримкою; виклик `limit()` у списку підзапитів не згадано.
- Висновок: використовувати як «м'який» захист від флуду (не як точний ліміт). Доступність на Free перевірено **практично**:
- **Результат (2026-12-14):** перший деплой на Free-акаунт Slotiva з binding `API_RATE_LIMIT` (60 запитів / 60 с, `namespace_id` "1001") пройшов успішно, Cloudflare показав його серед bindings як «Rate Limit». Тобто binding **доступний на Free**. Фактична робота `limit()` перевіряється тестом на етапі 3, коли з'являться `/api/*`.

**Заміри**
- Деплой: 231 KiB (gzip 47 KiB) разом зі статикою Mini App, Worker Startup Time 10 мс.
- Mini App JS: 221 KB (gzip 70 KB) — React + шрифти теми; оптимізація — етап 11.
