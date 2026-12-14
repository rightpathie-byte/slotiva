# Changelog

## Етап 2 — База і доменна логіка (2026-12-14)

**Зроблено**
- Схема D1 за `06-architecture.md` §6.1: 21 таблиця, міграція `migrations/0000_init.sql` (drizzle-kit). ID текстові, гроші в копійках, час — UTC ms. Міграцію застосовано локально.
- `shared/types.ts`: enum-и статусів, коди помилок §7.1, zod-схема налаштувань салону з типовими значеннями з `02-prd.md` §4, базові DTO.
- Чиста логіка `src/core/`: `time.ts` (локальний час ↔ UTC, перехід на літній/зимовий час), `slots.ts` (алгоритм §9.2), `rules.ts` (ліміти, дедлайн, наслідки скасування), `pricing.ts` (сума, режим оплати, передоплата), `money.ts`, `ids.ts`.
- Репозиторії `src/db/repos/`: tenants, catalog, bookings (умовна вставка §9.3 з ідемпотентністю), clients, jobs, invites. Сирий SQL виконується через `rawBatch` (див. «Рішення»).
- Пресети 4 ніш (Lumi, Brytva, Garage 47, Derma Lab): по 4 майстри, 11–13 послуг у 4 категоріях, графіки з перервами, тексти uk/en, фото `/media/<preset>/<name>.webp`.
- `src/data/source.ts`: інтерфейс `DataSource` (catalog, ensureCatalogInDb, busyIntervals, bookingsForSchedule, statsInputs), `ProductionSource`, `DemoSource`. Синтетика демо — заглушка `generateDemoBookings`, що повертає `[]` (етап 10).
- Тести: SL-01…13, SL-15, RU-01…06 (рівень `core/rules`), PR-01…04, AC-10, DM-05 + тести часу, пресетів і репозиторіїв. Усього 99 тестів.
- `tests/helpers/d1.ts`: тестова D1 на `node:sqlite` з RPath + лічильник записаних рядків з урахуванням індексів (для DM-06) + відкат batch не рахується.

**Рішення**
- **ID каталогу з пресету детерміновані:** `<tenantId>:m:oksana`, `<tenantId>:svc:…`. Так записи, створені до копіювання каталогу в D1, і далі вказують на тих самих майстрів. Решта ID — `crypto.randomUUID()`.
- **Без зовнішніх ключів на каталог** (`master_id`, `service_id`, `location_id`, `category_id`): у демо каталог може жити лише в коді. FK лишилися на tenants, users, clients, bookings.
- `master_services` і `booking_items` без `tenant_id`, як у §6.1: це дочірні таблиці, читаються лише через батьківську з фільтром за tenant.
- Копіювання каталогу рівно один раз — один атомарний batch: прапорець `catalog_materialized` 0 → 2, вставки з умовою «прапорець = 2», потім 2 → 1. Паралельний чи повторний виклик нічого не пише.
- Drizzle не вміє класти параметризований `db.run(sql)` у `db.batch` (падає й на справжній D1), тому умовні вставки йдуть через `rawBatch` — напряму в `D1Database.batch`.
- Сигнатури репозиторіїв: `(db, tenantId, …)`, як у RPath (`db, userId`). Винятки AC-10 — три функції, що *знаходять* tenant: `findDemoTenantByOwner`, `findProductionTenant`, `redeemInvite`.
- `touchTenant` оновлює `last_active_at` не частіше разу на годину — економія записів D1.
- Автумн-DST: година 03:00–03:59 буває двічі — слот показується один раз (перший).
- «Будь-який майстер»: порядок спроб — менше записів сьогодні, потім `sort` (`orderMastersForAny`).
- Послуга з кількома режимами оплати: діє найсуворіший (full > deposit > onsite); лічильник неявок переводить onsite у deposit.

**Заміри**
- SL-15: 10 майстрів × 14 днів < 5 мс (найкращий з 5 прогонів). Для звичайного дня UTC рахується без звернень до часового поясу — лише для днів переходу.
- Копіювання каталогу пресету в D1: < 400 записаних рядків разом з індексами (тест), один раз на пісочницю.
- Створення запису (1 послуга, 2 нагадування): 16 записаних рядків з індексами.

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
