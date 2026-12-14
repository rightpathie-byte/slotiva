# Changelog

## Етап 4 — Бот (2026-12-14)

**Зроблено**
- Команди `/start`, `/book`, `/my`, `/lang`, `/help`, `/admin` (лише demo) і deep links з `04-flows.md` §1: `book`, `my`, `admin`, а для `rebook_` / `resch_` / `bk_` кнопка веде на `#/go/{payload}`. `/start`: MSG-START для нового користувача, MSG-START-BACK (з найближчим записом) для повторного. У demo перший `/start` створює пісочницю (F-D1).
- Кнопки «Про салон» (MSG-ABOUT: адреса, години роботи, «Маршрут», Instagram) і «Хочу такого бота» (MSG-DEV з `CONTACT_LINKS`). `/lang` — вибір зберігається в `users.lang`. Контакт зберігається лише якщо `contact.user_id == from.id`. Будь-що інше → E19. Групи бот ігнорує.
- `src/bot/send.ts` — єдиний шлях надсилання: 403 → `bot_blocked = 1`, 429 → пауза `retry_after` і один повтор (до 5 с), інші помилки — у лог, без винятку. Коли людина знову пише боту, `bot_blocked` скидається.
- Тексти uk/en (`src/texts/`) дослівно з документів; таблиці дат і днів — `src/texts/formats.ts`, форматування — `src/core/format.ts`. Створення пісочниці винесено в `src/data/tenant.ts` (спільне для API і бота). `getMe` більше не викликається на кожен вебхук: дані бота беруться з конфігу.
- `npm run setup:bot`: команди, ім'я, короткий опис і опис окремо для `uk` і за замовчуванням (англійська); `/admin` лише в demo.
- Тести: TX-01, TX-02 (бот і Mini App), звірка текстів бота з `04-flows.md` / `03-brand.md`, заборонені слова, TX-04 (формати бота), команди, deep links, мова, контакт, E19, кнопки, JB-06 на рівні `send.ts`, 429. Усього 194 тести.

**Рішення**
- Нові тексти MSG-BOOK, MSG-MY, MSG-HELP, MSG-ADMIN, MSG-CONTACT-OK погоджено й додано в `04-flows.md` §1 (рішення 46–50 у `00-decisions.md`).
- `/admin` у production → E19. Deep link `admin` у production поки відкриває головне меню (адмінка для адмінів — етап 6). `inv_m_` / `inv_a_` — етап 6.
- Кнопка меню бота однакова для всіх мов («Записатися»): у `setChatMenuButton` немає `language_code`.
- Описи бота задаються лише в demo; для продакшн-салону — етап 12.

## Етап 3 — API клієнта (2026-12-14)

**Зроблено**
- `/api/*` на Hono: middleware перевіряє `Authorization: tma <initData>` (`verifyInitData` з RPath), ID користувача — лише з перевіреного initData. Далі: рядок `users`, салон (demo — пісочниця відвідувача, створюється першим запитом з ролями адмін + майстер «Оксана»; production — єдиний салон + `INITIAL_ADMIN_IDS`), ролі, `DataSource`. Охорона груп: `/api/admin/*` → admin, `/api/master/*` → master, `/api/demo/*` лише в demo.
- Ендпоінти клієнта з §7.2: `GET/PATCH /api/me`, `GET /api/salon` (ETag), `availability`, `slots`, `slots/nearest`, `POST /api/bookings`, `bookings/my`, `reschedule`, `cancel`, `review`; `GET /ics/:id?t=…` (HMAC з `LINK_SECRET`). Оплата (`/pay`, `/payment`) — етап 8. Мінімальний `GET /api/master/schedule` — для тесту AC-04.
- Запис — лише умовна вставка в одному batch (§9.3); перенесення — так само умовний UPDATE, що не бачить сам себе (OV-04), з переплануванням нагадувань (E14); скасування — статус, лічильник пізніх скасувань і скасування завдань в одному batch.
- `src/core/jobs.ts` — які завдання отримує запис (E12/E13), `src/core/ics.ts` — файл календаря і підпис посилання.
- Помилки — лише `{error:{code, details?}}` з кодами §7.1; `INTERNAL` — з `requestId`, деталі лише в лог.
- Rate limit — binding (на етапі 1 підтверджено, що працює на Free): `RL_WRITE` 10/60 с, `RL_READ` 60/60 с, `RL_ADMIN` 120/60 с, ключ — tg_id → `429 RATE_LIMITED`.
- Тимчасовий екран «API test» у Mini App (`#/dev`) для ручної перевірки; прибрати на етапі 5. `webapp/src/lib/api.ts` — клієнт API, лишається.
- Тести: OV-01…08 (OV-01 — два справді паралельні запити, обидва доходять до умовної вставки), AC-01…06, AC-08, RU-01…05 на рівні API, пісочниця, слоти, валідація, rate limit, .ics. Усього 171 тест.

**Рішення**
- **Три binding'и замість одного:** у binding'а один ліміт, а §3.4 вимагає різні для запису, читання й адмінки. Старий `API_RATE_LIMIT` перейменовано на `RL_READ` (той самий `namespace_id`).
- **`payOnSite`:** клієнт понад поріг неявок з `payOnSite` ≠ `false` → `422 PREPAY_REQUIRED`; Mini App бачить `mustPrepay` у `/api/me` і надсилає `payOnSite: false` → режим «на місці» стає передоплатою (30% за налаштуваннями). Якщо салон або послуга й так вимагають передоплату, `payOnSite: true` ігнорується.
- **Запис із передоплатою** до етапу 8: `pending_payment`, слот утримується 15 хв, `payment: null`, завдання `expire_payment`.
- **Повтор з тим самим `idempotencyKey`** → `200` з тим самим записом (новий — `201`). Ключ іншого клієнта → `422 VALIDATION`.
- **Тіло > 32 КБ** → `422 VALIDATION` (окремого коду в §7.1 немає).
- **Відгук** — лише на свій `completed`-запис, повторний ігнорується (`200`).
- **«Мої записи»:** майбутні = утримують час і ще не закінчились; решта (зокрема скасовані) — у «Минулих».
- **`.ics`:** booking шукається за ID без tenant (`findBookingForIcs` — виняток AC-10, доступ дає HMAC). Мова назв послуг — параметр `l=uk|en`. Посилання є лише в записів, що ще попереду; без `LINK_SECRET` посилань немає, маршрут дає 404.
- **Телефон API поки не вимагає:** контакт зберігає бот (етап 4), до того записатися без телефону можна; обов'язковість — в інтерфейсі (етап 5).
- Денний ліміт нових пісочниць і ледаче скидання демо — етап 10.

**Заміри** (Node, тестова база, найкращий з 7 прогонів; на Worker'і D1 — окремий I/O, не CPU)
- `GET /api/me` 0,7 мс · `GET /api/salon` 1,6 мс · `availability` 14 днів, «будь-який» 2,5 мс · `slots/nearest` 1,8 мс · `POST /api/bookings` 3,5 мс.
- Перший вхід у демо: ≤ 15 записаних рядків (тест): users + tenant + 2 memberships з індексами.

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
