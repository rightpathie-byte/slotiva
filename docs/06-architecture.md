# 06 — Архітектура

Основа — підходи RPath: один Worker, Hono + grammY (webhook), D1 + Drizzle, один cron, Mini App як static assets того самого Worker'а. Нижче — що беремо як є, що змінюємо і чому.

## 1. Ліміти Cloudflare Free, під які проєктуємо

Перевірено в документації Cloudflare 14.12.2026.

| Ліміт | Значення | Наслідок для архітектури |
|---|---|---|
| CPU на запит / cron | 10 мс | Жодних важких бібліотек на сервері; розрахунок слотів — прості цикли; JWT для Sheets — WebCrypto |
| Запити | 100 000 / добу (скидання 00:00 UTC) | Mini App кешує каталог; без полінгу частіше ніж раз на 3 с |
| Підзапити | 50 на виклик | Cron обробляє ≤ 16 завдань за запуск (як у RPath) |
| Cron Triggers | 5 на акаунт | Один cron `* * * * *` на все |
| D1: запитів на виклик | 50 (batch = 1 запит) | Групувати в `db.batch()` |
| D1: параметрів у запиті | 100 | Вставки ділити на частини (`src/db/batch.ts` з RPath) |
| D1: прочитано рядків | 5 000 000 / добу | Індекси під кожен частий запит |
| **D1: записано рядків** | **100 000 / добу**, кожен індекс = +1 запис | **Найвужче місце для демо** → див. розділ 5 |
| D1: розмір бази | 500 МБ | Не проблема |
| Static assets | 20 000 файлів, 25 МБ на файл | Фото демо — WebP у `webapp/public/` |

При перевищенні денних лімітів D1 запити повертають помилку до 00:00 UTC — тому бюджет записів у демо критичний.

## 2. Стек і бібліотеки

| Шар | Вибір | Примітка |
|---|---|---|
| Мова | TypeScript strict | як RPath (`noUncheckedIndexedAccess`) |
| Сервер | Cloudflare Worker + **Hono** | як RPath |
| Бот | **grammY**, webhook, `webhookCallback(bot, "std/http")` | як RPath; помилки → лог + 200 |
| БД | **D1 + Drizzle ORM**, міграції `drizzle-kit generate` → `wrangler d1 migrations apply` | як RPath |
| Валідація API | **zod** (v4) | у RPath — власний `validation.ts` (35 КБ); zod компактніший і дає типи DTO в `shared/` |
| Час | `date-fns` + `@date-fns/tz` | як RPath; лише через `src/core/time.ts`. Київ рахується за правилом, без бази tz (рішення 128) |
| Mini App | React 19 + Vite + Tailwind 4 + `@tailwindcss/vite` | як RPath |
| Дані в Mini App | **TanStack Query v5** | кеш + оптимістичні оновлення з відкатом (вимога «відгук ≤ 1 с») |
| Роутинг Mini App | **wouter** | 2 КБ, хеш-маршрути, підходить для `startapp`-параметрів |
| Анімації | `motion` | як RPath |
| Іконки | `lucide-react`, імпорт вибірково | як RPath |
| Шрифти | `@fontsource/wix-madefor-display` (cyrillic + latin), один для всіх тем | `05-design.md` §3 |
| Тести | Vitest + `node:sqlite`-обгортка під D1 | як RPath (`tests/helpers/d1.ts`) |
| Медіа | `sharp` лише в скрипті збірки | не потрапляє у Worker |

## 3. Структура проєкту

Один npm-пакет (як RPath), без workspaces.

```
/
├─ CLAUDE.md  README.md  CHANGELOG.md
├─ docs/                          # 00…11 — цей набір документів
├─ assets/                        # сирі фото (не деплояться)
├─ wrangler.jsonc  drizzle.config.ts  package.json  tsconfig.json  vitest.config.ts
├─ migrations/                    # SQL-міграції D1
├─ scripts/
│  ├─ setup-bot.ts                # setWebhook (secret_token), setMyCommands uk/en, setMyDescription, кнопка меню
│  ├─ optimize-media.ts           # assets/ → webapp/public/media/ (WebP 512 / 1280×720)
│  └─ init-tenant.ts              # продакшн: створити салон із пресету + перших адмінів
├─ shared/
│  ├─ constants.ts                # списки й межі без zod: звідси їх бере Mini App
│  └─ types.ts                    # DTO API, коди помилок, enum-и статусів (спільні з Mini App)
├─ src/
│  ├─ index.ts                    # Hono: /bot/webhook, /api/*, /pay/*, /ics/*, /media/*, scheduled()
│  ├─ env.ts                      # Env + хелпери (webAppUrl, botStartLink)
│  ├─ api/
│  │  ├─ index.ts                 # auth middleware (initData), tenant resolver, error handler
│  │  ├─ client.ts                # салон, слоти, записи клієнта, відгуки
│  │  ├─ admin/                   # schedule.ts, bookings.ts, catalog.ts, hours.ts, clients.ts, stats.ts, settings.ts, sheets.ts
│  │  ├─ master.ts
│  │  ├─ demo.ts                  # пресет, тема, скидання
│  │  └─ errors.ts                # ApiError + коди
│  ├─ bot/
│  │  ├─ index.ts                 # createBot(env)
│  │  ├─ handlers/                # start.ts, contact.ts, callbacks.ts, review.ts, lang.ts, fallback.ts
│  │  ├─ keyboards.ts
│  │  └─ send.ts                  # обгортка sendMessage: 403 → bot_blocked
│  ├─ pay/
│  │  ├─ provider.ts              # інтерфейс PaymentProvider
│  │  ├─ mono.ts                  # plata by mono
│  │  ├─ webhook.ts               # /pay/:provider/webhook
│  │  └─ reconcile.ts             # звірка статусів
│  ├─ scheduler/
│  │  ├─ index.ts                 # runScheduled: черга scheduled_jobs + обслуговування
│  │  └─ jobs/                    # reminder.ts, review.ts, expirePayment.ts, digest.ts, sheets.ts, demoCleanup.ts
│  ├─ core/                       # ЧИСТА логіка без I/O, 100% під тестами
│  │  ├─ time.ts                  # локальна дата/час ↔ UTC, DST
│  │  ├─ slots.ts                 # розрахунок вільних слотів (розділ 9)
│  │  ├─ rules.ts                 # ліміти, дедлайни, передоплата, хто що може
│  │  ├─ pricing.ts               # сума, передоплата (фікс/%), копійки
│  │  ├─ stats.ts                 # агрегації статистики
│  │  ├─ demo/synthetic.ts        # детермінований генератор демо-записів (розділ 5)
│  │  ├─ ics.ts                   # файл «Додати в календар»
│  │  ├─ ids.ts  crypto.ts  money.ts
│  ├─ db/
│  │  ├─ schema.ts                # Drizzle-схема (розділ 6)
│  │  ├─ client.ts  batch.ts      # з RPath
│  │  └─ repos/                   # tenants, catalog, bookings, clients, payments, jobs, reviews, invites
│  ├─ data/source.ts              # DataSource: ProductionSource / DemoSource (розділ 5)
│  ├─ presets/                    # salon.ts, barbershop.ts, sto.ts, clinic.ts — каталог, тексти, тема, демо-патерни
│  ├─ integrations/sheets.ts      # Google Sheets API (сервісний акаунт, JWT через WebCrypto)
│  └─ texts/                      # uk.ts, en.ts, i18n.ts — усі тексти бота (ключі з 04-flows)
├─ webapp/
│  ├─ index.html  vite.config.ts  tsconfig.json
│  ├─ public/media/<preset>/*.webp, public/media/brand/
│  └─ src/
│     ├─ main.tsx  App.tsx  routes.tsx
│     ├─ api/                     # fetch-клієнт + хуки TanStack Query
│     ├─ theme/                   # tokens.css (3 теми × 2 режими), fonts.ts, applyTelegramTheme.ts
│     ├─ lib/                     # telegram.ts (MainButton, BackButton, Haptic), format.ts, draft.ts
│     ├─ components/              # компоненти з 05-design §6
│     ├─ screens/client|admin|master|demo/
│     └─ texts/                   # uk.ts, en.ts
└─ tests/                         # *.test.ts + helpers/d1.ts
```

## 4. Режими й мультитенантність

- **Одне розгортання = один бот.** `MODE=production`: один салон (tenant) на базу, створюється `scripts/init-tenant.ts`. `MODE=demo`: тисячі салонів-пісочниць, по одній на відвідувача.
- **Кожна бізнес-таблиця має `tenant_id`**, кожен запит фільтрує за ним (як `user_id` у RPath). Тест доводить ізоляцію (S-01).
- **Визначення tenant у запиті:** production — єдиний tenant; demo — tenant, де `owner_tg_id = користувач` (створюється при першому зверненні).
- **Ролі** — таблиця `memberships (tenant_id, tg_id, role, master_id)`. У демо відвідувач має всі три ролі свого салону (адмін + клієнт + майстер «Оксана»).

## 5. Демо-режим без перевищення лімітів D1

**Проблема.** Повністю засіяний демо-салон (майстри, послуги, графіки, ~250 записів за 30 днів для статистики, клієнти, відгуки) — це ~2 000 записаних рядків з індексами. 100 000 / 2 000 = **лише ~50 нових відвідувачів на добу**, а щоденне скидання всіх пісочниць з'їло б ліміт повністю.

**Рішення: «копіювання при зміні» + синтетичні записи.**

| Дані | Де живуть у демо | Скільки записів у D1 |
|---|---|---|
| Каталог (послуги, майстри, графіки, перерви) | У коді пресету (`src/presets/*.ts`), поки адмін нічого не змінив. Перша зміна каталогу копіює весь каталог пресету в D1 для цього tenant рівно один раз: один атомарний batch, `catalog_materialized` 0 → 2 (копіюється), вставки з умовою «= 2», потім 2 → 1 | 0, або ~120 один раз при першому редагуванні |
| «Чужі» записи (завантаженість ~60%, історія за 30 днів, статистика, відгуки) | Генеруються функцією `core/demo/synthetic.ts` детерміновано з `(tenant.seed, дата, пресет)` — не зберігаються | 0 |
| Дії адміна над синтетичним записом («Не прийшов», скасувати) | Таблиця `demo_overrides (tenant_id, synthetic_id, status)` | 1–2 на дію |
| Записи, створені відвідувачем | Звичайні таблиці `bookings`, `booking_items`, `scheduled_jobs` | ~10–15 на запис |
| Tenant, membership, клієнт | Звичайні таблиці | ~8 при першому вході |

Бюджет: перший вхід + 2–3 записи + кілька дій ≈ 50–80 записаних рядків. Виміряно (DM-06): повний шлях відвідувача — 70 рядків, подальше видалення його пісочниці — ще 44. Ліміт — **500 нових пісочниць на добу** (≈ 57 000 рядків), решта — на повторні візити й зміни каталогу.

**Скидання.** Не масове. Ледачий підхід:
- у `tenants.demo_day` — дата останнього скидання; демо-день починається о 04:00 за Києвом; перший запит застосунку з `demo_day < сьогодні` одним атомарним batch видаляє збережені дані цього tenant (їх мало), повертає налаштування й каталог пресету і оновлює дату. Ніша, мова й картка самого відвідувача лишаються. Кнопки в чаті скидання не запускають;
- кнопка «Скинути демо» робить те саме негайно;
- cron щохвилини з 04:00 до 07:00 за Києвом, по 3 пісочниці, видаляє неактивні > 3 днів разом з ім'ям і телефоном відвідувача (у `users` лишаються ID і мова).

**Синтетичний генератор** (`generateDemoBookings(preset, seed, fromDate, toDate)`): чиста функція з PRNG (mulberry32 від `seed + дата`), повертає записи з `id = "syn_<дата>_<n>"`, клієнтами з пулу українських імен, послугами пресету, статусами (минулі: 85% completed, 8% cancelled, 7% no_show) і відгуками для частини completed. Сітка: заповнює ~60% робочого часу майстра, не перетинається з перервами; між візитами щонайменше 15 хв, решта вільного часу здебільшого одним вікном (рішення 118). Однаковий вхід → однаковий результат (тест).

Уже обчислені дні лишаються в пам'яті процесу (до 250 днів) і служать наступним екранам; без них результат той самий, лише повільніше (рішення 132).

Вкладка «Клієнти» показує вигаданих клієнтів лише для перегляду, без телефонів (`syntheticClients`). «Мої записи» → «Минулі» додає три вигадані візити самого відвідувача (`visitorHistory`, рішення 131).

**Злиття даних.** Репозиторії мають інтерфейс `DataSource`: `catalog(tenant)`, `busyIntervals(tenant, master, range)`, `bookingsForSchedule(tenant, range)`, `statsInputs(tenant, range)`. Реалізація `ProductionSource` читає лише D1; `DemoSource` зливає D1 + пресет + синтетику + `demo_overrides`. Решта коду не знає, в якому вона режимі.

## 6. Схема бази (Drizzle, SQLite)

Позначення: `PK` — первинний ключ, `FK` — зовнішній, `idx` — індекс. Час-моменти — unix ms (UTC, integer). Гроші — копійки (integer). Тексти, що мають дві мови, — `*_uk` / `*_en`. ID — `text` (`crypto.randomUUID()`), бо створюються в коді до вставки (потрібно для атомарних batch, розділ 9.3). Виняток — каталог із пресету (локація, категорії, послуги, майстри, графіки, перерви): сталі ID `<tenant_id>:<вид>:<ключ>` (`…:m:oksana`, `…:svc:manicure-classic`), однакові в коді й після копіювання в D1, щоб записи, зроблені до копіювання, вказували на тих самих майстрів (рішення 43).

**Зовнішні ключі** — лише на `tenants`, `users`, `clients`, `bookings`. На каталог (`location_id`, `category_id`, `service_id`, `master_id`) FK немає: у демо каталог може жити лише в коді пресету (рішення 44). Позначка «FK» біля цих полів нижче означає логічний зв'язок.

### 6.1 Таблиці

**tenants** — салон
| Поле | Тип | Примітка |
|---|---|---|
| id | text PK | |
| mode | text | `demo` / `production` |
| owner_tg_id | integer null | демо: відвідувач; idx unique для demo |
| preset | text | `salon` / `barbershop` / `sto` / `clinic` |
| theme | text | `powder` / `sage` / `sand` |
| name, tagline_uk, tagline_en, description_uk, description_en | text | |
| address, address_en, lat, lng, phone, instagram | text/real | `address_en` — адреса англійською (рішення 56); порожня → `address` |
| timezone | text | IANA, типово `Europe/Kyiv` |
| default_lang | text | `uk` / `en` |
| settings | text (JSON) | правила з `02-prd.md` §4: `{slotStepMin, bufferMin, horizonDays, minLeadMin, cancelDeadlineH, manualApproval, payment:{mode, prepayType, prepayValue}, maxActive, prepayThreshold, digestTime, reviewDelayH}`; валідується zod |
| catalog_materialized | integer (bool) | демо: каталог уже в D1 |
| seed | integer | демо: зерно синтетики |
| demo_day | text | `YYYY-MM-DD` останнього скидання |
| demo_changes | integer | Демо: витрачений за демо-день запас змін (DM-08) |
| sheets_id | text null | ID Google-таблиці |
| cover | text null | Своя обкладинка: `tg:<file_id>`; порожньо = типове фото ніші (рішення 135) |
| last_active_at, created_at | integer | idx (mode, last_active_at) — для прибирання |

**users** — людина Telegram (глобально)
| tg_id integer PK | first_name, last_name, username text | lang text | phone text null | bot_blocked integer | created_at |

**memberships**
| tenant_id FK, tg_id FK — PK(tenant_id, tg_id, role) | role text (`admin`/`master`) | master_id text null |

Клієнт — не роль, а запис у `clients`.

**clients**
| Поле | Тип | Примітка |
|---|---|---|
| id | text PK | |
| tenant_id | text FK | |
| tg_id | integer null | null = клієнт «телефоном»; unique(tenant_id, tg_id) |
| name, phone | text | idx (tenant_id, phone) |
| no_show_count, late_cancel_count | integer | |
| blocked | integer | |
| created_at | integer | |

**locations** — `id, tenant_id, name, address, lat, lng` (MVP: одна на tenant).

**service_categories** — `id, tenant_id, name_uk, name_en, icon, sort`.

**services**
| id | tenant_id | category_id | name_uk, name_en | price_minor integer | duration_min integer (кратне 15) | payment_mode text (`inherit`/`onsite`/`deposit`/`full`) | icon | visible integer | sort | deleted_at integer null |
idx (tenant_id, visible, sort)

**masters**
| id | tenant_id | location_id | name | title_uk, title_en | photo text (шлях `/media/...` або `tg:<file_id>`) | sort | visible | deleted_at | idx (tenant_id, visible, sort)

**master_services** — PK(master_id, service_id), idx(service_id). Без `tenant_id`, як і `booking_items`: дочірні таблиці, читаються лише через батьківську з фільтром за tenant.

**working_hours** — `id, tenant_id, master_id, weekday (0=пн…6=нд), start_min, end_min`; кілька рядків на день дозволено. idx(master_id, weekday).

**breaks** — `id, tenant_id, master_id, weekday, start_min, end_min`.

**time_off** — `id, tenant_id, master_id, start_at, end_at, kind (dayoff|vacation|sick|blocked), note`; idx(master_id, start_at).

**bookings**
| Поле | Тип | Примітка |
|---|---|---|
| id | text PK | |
| tenant_id, location_id, client_id, master_id | text FK | |
| start_at, end_at | integer | end = start + сума тривалостей |
| status | text | `pending_payment` / `pending_approval` / `confirmed` / `completed` / `no_show` / `cancelled_client` / `cancelled_salon` / `expired` |
| source | text | `telegram` / `phone` |
| total_minor, prepay_minor | integer | |
| payment_mode | text | зафіксований на момент запису |
| cancel_deadline_at | integer | |
| hold_until | integer null | для `pending_payment` |
| client_confirmed_at | integer null | «Підтверджую» з нагадування |
| late_cancel | integer | |
| cancel_reason | text null | |
| idempotency_key | text | unique(tenant_id, idempotency_key) |
| group_id | text null | візит до кількох майстрів (рішення 113): id його першого запису; частковий idx, лише де не null |
| version | integer | оптимістичне блокування (E21) |
| created_at, updated_at | integer | |

Індекси: **(tenant_id, master_id, start_at)** — слоти й розклад; (client_id, start_at) — «Мої записи», ліміт активних, видалення клієнта без повного перегляду таблиці; (status, hold_until) — протермінування оплат.

**booking_items** — PK(booking_id, position); `service_id, name_uk, name_en, price_minor, duration_min` (знімок на момент запису, E9).

**payments**
| id | tenant_id | booking_id FK | provider text | provider_invoice_id text unique | kind (`deposit`/`full`) | amount_minor | status (`created`/`processing`/`success`/`failure`/`expired`/`reversed`) | provider_modified_at | refunded_minor | refund_status (`null`/`requested`/`processing`/`done`/`failed`) | refund_ext_ref | refund_due_minor (скільки треба повернути всього) | refund_minor (сума останнього повернення) | page_url | last_checked_at | created_at, updated_at |
idx (status, created_at) — звірка.

**payment_events** — `id, provider, event_key unique (invoiceId + modifiedDate), received_at` — ідемпотентність вебхуків. Деталі — `07-payments.md`.

**reviews** — `id, tenant_id, booking_id unique, master_id, client_id, rating, comment, created_at`; idx(master_id).

**scheduled_jobs** (патерн RPath)
| id | tenant_id | kind (`reminder24`/`reminder2`/`review`/`expire_payment`/`digest`/`sheets_sync`) | ref_id | run_at | status (`pending`/`done`/`cancelled`/`failed`) | attempts | unique(kind, ref_id) | idx(status, run_at)

**invites** — `token text PK, tenant_id, role, master_id null, expires_at, used_at`.

**bot_state** — `tg_id PK, awaiting text (`review_comment`), ref_id, expires_at` — очікування коментаря до відгуку.

**daily_stats** — `day text PK` (дата за Києвом), `errors`, `sandboxes`, `reported_at null` — лічильники помилок і нових пісочниць та позначка «звіт за цю добу надіслано». Без `tenant_id`: стосується всього розгортання.

**demo_overrides** — PK(tenant_id, synthetic_id), `status, updated_at`.

### 6.2 Зв'язки

`tenants 1—N` усе інше · `bookings N—1 clients, masters` · `bookings 1—N booking_items, payments, scheduled_jobs` · `bookings 1—1 reviews` · `masters N—N services` через `master_services`.

### 6.3 Міграції

`0000_init.sql` — уся схема. Далі лише нові міграції, старі не редагуються (правило RPath). Демо-дані **не** засіваються міграцією — вони в пресетах.

## 7. API (Hono)

### 7.1 Загальне

- Усі `/api/*` вимагають заголовок `Authorization: tma <initData>`. Перевірка — `verifyInitData` з RPath (HMAC-SHA256, `auth_date` ≤ 24 год). Помилка → `401 INIT_DATA_EXPIRED` або `401 UNAUTHORIZED`.
- Middleware кладе в контекст: `tgUser`, `user`, `tenant`, `roles`, `db`, `source: DataSource`, `now`.
- Валідація тіла й query — zod-схеми з `shared/types.ts`; помилка → `422 VALIDATION`.
- Відповідь помилки завжди `{ "error": { "code": "...", "details"?: {...} } }`. Тексти для людей формує Mini App за кодом (`04-flows.md`).

**Коди помилок:** `UNAUTHORIZED`, `INIT_DATA_EXPIRED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `SLOT_TAKEN`, `LIMIT_ACTIVE`, `CLIENT_BLOCKED`, `PREPAY_REQUIRED`, `DEADLINE_PASSED`, `OUT_OF_HOURS`, `OVERLAP`, `HAS_BOOKINGS`, `VERSION_CONFLICT`, `PAYMENT_FAILED`, `RATE_LIMITED`, `DEMO_LIMIT` (429, денний запас змін у демо), `DEMO_BUSY` (503, `details.links` — контакти розробника), `INTERNAL`.

### 7.2 Клієнт

| Метод і шлях | Призначення | Відповідь / помилки |
|---|---|---|
| `GET /api/me` | Хто я: профіль, ролі, режим, тема, мова, чи є телефон | |
| `PATCH /api/me` | `{lang?, name?, phone?}`; телефон нормалізується до `+380…` (рішення 108) | `VALIDATION` `{fields: ["phone"]}` |
| `GET /api/salon` | Профіль салону, категорії, послуги, майстри з рейтингом | ETag; кеш у Mini App 5 хв |
| `GET /api/availability?services=a,b&master=id\|any&from=YYYY-MM-DD&days=14` | Для стрічки днів: кількість вільних слотів на день | |
| `GET /api/slots?services=…&master=…&date=…` | Слоти дня, згруповані ранок/день/вечір | |
| `GET /api/slots/nearest?services=…&master=…` | 2–3 найближчі слоти для «Найближчі вільні» | |
| `POST /api/bookings` | `{services, master, startAt, name, payOnSite?, idempotencyKey}` | `201 {booking, payment?}` · `409 SLOT_TAKEN {alternatives}` · `422 LIMIT_ACTIVE / CLIENT_BLOCKED / PREPAY_REQUIRED` |
| `…&move=<bookingId>` до `slots` і `availability` (`&whole=1` — увесь візит) | Час для перенесення: власний старий час вільний, послуги й тривалість — як у записі | `NOT_FOUND` |
| `GET /api/plans?services=a,b` або `?visit=<bookingId>` | До трьох розкладів до кількох майстрів (`core/plan.ts`): для нових послуг або для перенесення візиту | `VALIDATION` |
| `POST /api/visits` | `{parts: [{services, master, startAt}], name, payOnSite?, idempotencyKey}` — усі або жоден | `201 {bookings, payment?}` · помилки як у `POST /api/bookings` |
| `POST /api/visits/:id/reschedule` | `{parts: [{bookingId, startAt, master?}]}` — весь візит одразу | `409 SLOT_TAKEN` · `422 DEADLINE_PASSED` |
| `POST /api/visits/:id/cancel` | Скасувати весь візит (`id` — будь-який його запис) | |
| `GET /api/bookings/my?tab=upcoming\|past` | «Мої записи» | |
| `POST /api/bookings/:id/reschedule` | `{startAt, master?}` | `409 SLOT_TAKEN` · `422 DEADLINE_PASSED` |
| `POST /api/bookings/:id/cancel` | Скасування (пізнє — з `late:true` у відповіді) | |
| `POST /api/bookings/:id/pay` | Створити/повторити рахунок → `{pageUrl, holdUntil}` | |
| `POST /api/bookings/:id/pay-onsite` | «Оплачу на місці» після невдалої оплати (рішення 76) | `PREPAY_REQUIRED` |
| `GET /api/bookings/:id/payment` | Статус оплати (полінг раз на 3 с на S-PAY-WAIT; сервер сам звіряє з провайдером, якщо вебхука ще немає) | |
| `POST /api/bookings/:id/review` | `{rating, comment?}` | |
| `GET /ics/:bookingId?t=<hmac>` | Файл .ics «Додати в календар» (без initData, підпис HMAC) | |

Телефон: `WebApp.requestContact()` надсилає контакт **боту**; бот зберігає його, якщо `contact.user_id == from.id`. Mini App після згоди перевіряє `GET /api/me` до появи телефону (≤ 8 спроб, раз на секунду); якщо він не з'явився — поле для номера, `PATCH /api/me`.

### 7.3 Адмін (`role=admin`)

| Метод і шлях | Призначення |
|---|---|
| `GET /api/admin/schedule?from&to&masters` | Записи, перерви, закритий час, вільні вікна за період |
| `GET /api/admin/bookings/:id` | Картка з історією клієнта |
| `POST /api/admin/bookings` | Ручний запис (`source=phone` або існуючий клієнт) |
| `POST /api/admin/visits` | `{client, parts: [{services, master, startAt}], idempotencyKey}` — ручний запис до кількох майстрів, усі частини або жодна |
| `POST /api/admin/bookings/:id/{arrived\|no-show\|cancel\|reschedule\|approve\|decline}` | Дії; тіло містить `version` |
| `POST /api/admin/bookings/:id/remind-now` | Лише demo: надіслати нагадування негайно |
| `GET/POST/PATCH/DELETE /api/admin/{categories\|services\|masters}` | Каталог (DELETE = soft-delete; з майбутніми записами → `409 HAS_BOOKINGS {n}`) |
| `GET /api/admin/{services\|masters}/:id/upcoming` | `{n}` майбутніх записів — попередження перед приховуванням |
| `PUT /api/admin/{categories\|services\|masters}/order` | `{ids}` — новий порядок |
| `GET/PUT /api/admin/masters/:id/hours` | Тижневий графік + перерви цілком |
| `POST/DELETE /api/admin/masters/:id/time-off` | Вихідні, відпустки, закритий час |
| `POST /api/admin/masters/:id/unavailable/preview` | `{from,to}` → зачеплені записи + можливі заміни |
| `POST /api/admin/masters/:id/unavailable/apply` | `{from,to,reason,decisions:[{bookingId, action:"transfer"\|"cancel", toMaster?}]}` |
| `POST /api/admin/masters/:id/invite` | Посилання `inv_m_<token>` |
| `GET /api/admin/stats?from&to` | Показники + порівняння з попереднім періодом |
| `GET /api/admin/clients?q` · `GET /api/admin/clients/:id` | Список і картка |
| `POST /api/admin/clients/:id/{block\|unblock\|reset-counters}` | |
| `GET/PATCH /api/admin/settings` | Профіль салону, правила, тема |
| `POST /api/admin/admins/invite` | `inv_a_<token>` |
| `POST /api/admin/sheets/connect` · `GET /api/admin/sheets` | Google Sheets: `{link}` → перевірка доступу (`422 SHEETS_NO_ACCESS`); у демо — `403` |

### 7.4 Майстер (`role=master`)

`GET /api/master/schedule?from&to` · `POST /api/master/bookings/:id/{arrived|no-show}`.

### 7.5 Демо

`POST /api/demo/preset {preset}` · `POST /api/demo/theme {theme}` · `POST /api/demo/reset`. Доступні лише в `MODE=demo`, інакше 404.

### 7.6 Медіа

`GET /media/tg/:fileId` — фото майстрів, завантажені адміном через бота (продакшн): Worker бере файл через `getFile` і кешує в Cache API та браузері на 30 днів. Віддає лише фото майстрів і обкладинку цього салону, у демо — 404 (рішення 134); адреса файлу в Telegram містить токен, тому назовні не виходить. Без R2 — не потрібна платіжна картка в Cloudflare. Демо-фото — статика `/media/<preset>/*.webp`.

## 8. Бот, вебхуки, cron

### 8.1 Маршрути Worker'а

`wrangler.jsonc` → `assets.run_worker_first: ["/api/*", "/bot/*", "/pay/*", "/ics/*", "/media/tg/*"]`, решта — SPA.

| Шлях | Хто кличе | Захист |
|---|---|---|
| `POST /bot/webhook` | Telegram | `X-Telegram-Bot-Api-Secret-Token` = `WEBHOOK_SECRET` (`safeEqual`) |
| `POST /pay/mono/webhook` | monobank | Підпис `X-Sign` (ECDSA, публічний ключ mono) — обов'язково; деталі `07-payments.md` |

Обробка вебхука бота — як у RPath: помилки логуються, відповідь завжди 200 (інакше Telegram повторює оновлення).

### 8.2 Бот (grammY)

Обробники: `/start` (+ payload `inv_m_`, `inv_a_`, `rebook_`, …), `/book`, `/my`, `/lang`, `/help`, `/admin` (demo), `message:contact`, `message:photo` (фото майстра або обкладинка, лише адмін у production), callback-кнопки (`r:confirm:<id>`, `r:cancel:<id>`, `rv:<id>:<1-5>`, `adm:approve:<id>`, …), текст (коментар відгуку, якщо `bot_state.awaiting`, інакше E19). Усі надсилання — через `bot/send.ts`: 403 → `users.bot_blocked = 1`.

### 8.3 Cron — один `* * * * *`

Спершу один запит `scheduler/due.ts`: що з таблиці нижче має роботу саме зараз. Решта не запускається, тож порожня хвилина — це 1 запит (кожна п'ята — 2).

| Що | Коли | Ліміт за запуск |
|---|---|---|
| Черга `scheduled_jobs` (`status=pending AND run_at <= now`) | щохвилини | ≤ 16 завдань (≤ 50 підзапитів) |
| Звірка «зависших» оплат (`created/processing` > 2 хв без вебхука) | щохвилини | ≤ 5 запитів до провайдера |
| Протермінування `pending_payment` з `hold_until < now` | щохвилини | одним UPDATE + завдання на повідомлення |
| Автостатус `completed` (через 1 год після кінця, не no_show) | щохвилини | одним UPDATE, ≤ 50 візитів |
| Планування дайджестів на `digestTime` салону | раз на 5 хв | 2 запити; у демо — лише активні за 24 год |
| Звіт розробнику за вчора | з 09:00 за Києвом, раз на добу | 6 підзапитів |
| Записи без відповіді салону, час яких настав (JB-11) | щохвилини | 1 візит за запуск |
| Прибирання неактивних пісочниць | щохвилини 04:00–07:00 за Києвом | 3 пісочниці, 4 підзапити |

**Коли створюються завдання:** при записі — `reminder24` (якщо до візиту > 24 год), `reminder2` (якщо > 2 год), `review` (кінець + 2 год), `expire_payment` (якщо оплата), `sheets_sync`. При перенесенні — старі `cancelled`, нові створюються. При скасуванні — усі `cancelled`, крім `sheets_sync`: після кожної зміни запису він планується заново на «зараз» (лише якщо підключено таблицю). `digest` — щодня на `digestTime` для кожного майстра з прив'язаним Telegram.

**Ідемпотентність:** завдання беруться через `UPDATE … SET status='done' WHERE id=? AND status='pending'` і надсилаються лише якщо `changes = 1`; unique(kind, ref_id) не дає дублів. Коли Telegram відмовив (429, 5xx), завдання повертається в чергу, до 5 спроб; коли зв'язок обірвався і невідомо, чи дійшло, — ні: краще пропуск, ніж дубль. Дайджест — один рядок на майстра (`ref_id` = `<tenant>:<tgId>`), щовечора переноситься на наступний день. `expire_payment` теж береться в оренду і завершується після обробки: його дії умовні, тож повтор безпечний. Виняток — `sheets_sync`: його повтор безпечний, тому завдання «орендується» (`run_at` +5 хв, статус лишається `pending`) і стає `done` після успіху; якщо Worker обірветься, експорт не загубиться. Запізнення нагадування ≤ 1–2 хв.

## 9. Розрахунок вільних слотів (`core/slots.ts`)

### 9.1 Вхід і вихід

```ts
computeSlots({
  date: "2026-12-19",            // локальна дата салону
  tz: "Europe/Kyiv",
  now: number,                    // unix ms
  durationMin: number,            // сума тривалостей обраних послуг
  rules: { stepMin, bufferMin, minLeadMin, horizonDays },
  masters: Array<{
    id: string;
    hours: Array<{ startMin, endMin }>;      // робочі інтервали цього дня тижня
    breaks: Array<{ startMin, endMin }>;
    timeOff: Array<{ startAt, endAt }>;     // UTC
    busy: Array<{ startAt, endAt }>;        // записи (статуси, що займають час) + синтетика в демо
    bookingsToday: number;                  // для вибору при «будь-який»
    sort: number;
  }>,
}): Array<{ startAt: number; masterIds: string[] }>
```

Статуси, що займають час: `pending_payment` (з `hold_until > now`), `pending_approval`, `confirmed`.

### 9.2 Алгоритм

1. **Межі.** Якщо `date` < сьогодні або > сьогодні + `horizonDays` → `[]`.
2. **Для кожного майстра:**
   1. Робочі інтервали дня = `hours` мінус `breaks` (у хвилинах доби).
   2. Перевести в UTC: `localToUtc(date, minute, tz)` — через `src/core/time.ts` (Київ — за правилом, інші пояси — `@date-fns/tz`), коректно для днів переходу часу (E15).
   3. Відняти `timeOff`.
   4. Зайнятість кожного запису: `[startAt, endAt + bufferMs)`.
   5. Кандидати: від початку кожного робочого інтервалу з кроком `stepMin`, вирівняні до сітки від локальної півночі (`xx:00, xx:15…`).
   6. Кандидат `s` валідний, якщо:
      - `[s, s + D)` повністю в робочому інтервалі (кінець послуги не виходить за кінець дня/перерву);
      - `[s, s + D + bufferMs)` не перетинається з жодною зайнятістю;
      - `s ≥ now + minLeadMin`.
3. **Злиття:** `Map<startAt, masterIds[]>`, відсортовано за часом.
4. **Групи для UI:** ранок < 12:00 ≤ день < 17:00 ≤ вечір (за локальним часом) — робить Mini App.

Складність: ≤ 10 майстрів × ≤ 60 кандидатів × ≤ 30 зайнятостей — мікросекунди, у межах 10 мс CPU.

**«Будь-який вільний»:** при створенні запису з `master=any` сервер бере `masterIds` для обраного `startAt`, сортує за `bookingsToday`, потім `sort`, і пробує вставку з кожним по черзі, доки одна не вдасться.

### 9.3 Захист від подвійного запису (E1)

D1 виконує кожен SQL-оператор атомарно, а `batch` — однією транзакцією. Тому вставка — умовна, без окремої «перевірки, потім запису»:

```sql
INSERT INTO bookings (id, tenant_id, master_id, start_at, end_at, status, …)
SELECT :id, :tenant, :master, :start, :end, :status, …
WHERE NOT EXISTS (
  SELECT 1 FROM bookings
  WHERE tenant_id = :tenant AND master_id = :master
    AND status IN ('pending_payment','pending_approval','confirmed')
    AND (status <> 'pending_payment' OR hold_until > :now)
    AND start_at < :end + :buffer
    AND end_at + :buffer > :start
);
-- у тому ж batch:
INSERT INTO booking_items (...) SELECT ... WHERE EXISTS (SELECT 1 FROM bookings WHERE id = :id);
INSERT INTO scheduled_jobs (...) SELECT ... WHERE EXISTS (SELECT 1 FROM bookings WHERE id = :id);
```

Якщо перший оператор вставив 0 рядків → `409 SLOT_TAKEN` + 3 альтернативи з `computeSlots`. Робочі години, перерви, `time_off` і синтетика демо перевіряються в коді перед вставкою. `idempotencyKey` (unique) захищає від подвійного натискання (E7): повтор повертає вже створений запис.

### 9.3а Візит до кількох майстрів (`core/plan.ts`, рішення 113)

`freeDay` дає вільні проміжки кожного майстра за день, `planVisits` перебирає порядок послуг (до 6) і майстрів і залишає ланцюжок із найменшим очікуванням; день пізніше «коштує» 30 хв очікування, найбільше разом — 90 хв. Запис: один `batch`, у кожній вставці умова про **всі** частини візиту, тому вставляються всі рядки або жоден; так само перенесення. Найгірший випадок — менше 8 мс (MV-06).

### 9.4 Ліміти клієнта (`core/rules.ts`)

Перед вставкою: `blocked` → `CLIENT_BLOCKED`; кількість майбутніх `confirmed/pending_*` ≥ `maxActive` → `LIMIT_ACTIVE`; `no_show_count + late_cancel_count ≥ prepayThreshold` і режим «на місці» → `PREPAY_REQUIRED`. Адмін ці ліміти обходить.

## 10. Mini App

- **Запуск:** `telegram-web-app.js` → `ready()`, `expand()`, тема (`05-design.md` §2.6), мова, `startapp`-параметр → маршрут.
- **Маршрути (wouter, hash):** `#/` · `#/book/services` · `#/book/master` · `#/book/time` · `#/book/contact` · `#/book/confirm` · `#/pay/:id` · `#/done/:id` · `#/my` · `#/review/:id` · `#/profile` · `#/admin/...` · `#/master/...`.
- **Стан запису (чернетка)** — у `sessionStorage` + `CloudStorage` Telegram, живе 30 хв (E8).
- **API-клієнт** додає `Authorization: tma …`, по коду помилки показує текст із `texts/`, на `401 INIT_DATA_EXPIRED` — екран E16.
- **Оптимістичні дії:** скасування, «Прийшов/Не прийшов», зміни каталогу — `onMutate` у TanStack Query, відкат + тост при помилці.
- **Збірка:** `vite build` → `webapp/dist`, віддається тим самим Worker'ом. Шрифти й екрани адмінки — окремими чанками (`lazy()`), щоб клієнтська частина була легкою.

## 11. Інтеграції

**Google Sheets (A-10).** Сервісний акаунт: `GOOGLE_SA_EMAIL` + `GOOGLE_SA_KEY` (PKCS8) у секретах. JWT RS256 підписується WebCrypto, access token кешується в Cache API на 50 хв. Експорт — завдання `sheets_sync` у cron (не в запиті користувача), до 16 записів за раз чотирма запитами: ID з колонки A → `values:batchUpdate` наявних рядків → `sheetId` аркуша → `appendCells` нових (не `values:append`: він пропускає приховану колонку ID і зсуває рядок), на аркуш «Slotiva». Помилка → `attempts+1`, повтор через 1/5/30/30 хв, після 5 невдач — одне `MSG-ADM-SHEETS-FAIL` і повтори щогодини добу (рішення 71). У демо експорт іде в одну спільну демо-таблицю з анонімізованими даними («Клієнт #4821», телефон замаскований, назви — з пресету) — без справжніх імен відвідувачів.

**Платежі** — інтерфейс `PaymentProvider` у `src/pay/provider.ts`, реалізація для mono; повністю — `07-payments.md`.

## 12. Змінні середовища

| Назва | Тип | Приклад / примітка |
|---|---|---|
| `MODE` | var | `demo` / `production` |
| `PUBLIC_URL` | var | `https://slotiva.<subdomain>.workers.dev` |
| `BOT_USERNAME` | var | `slotiva_bot` |
| `DEFAULT_TIMEZONE` | var | `Europe/Kyiv` |
| `CONTACT_LINKS` | secret (JSON) | `[{"label":"Telegram","url":"https://t.me/…"},…]` — вводить автор. Секрет, бо репозиторій публічний; не дублювати у `vars` |
| `INITIAL_ADMIN_IDS` | var | продакшн: запасний вхід адміністратора за Telegram ID, без сповіщень; основних додає `init-tenant` (рішення 133) |
| `PAYMENT_PROVIDER` | var | `mono` |
| `DEV_TELEGRAM_ID` | secret | Telegram ID розробника для щоденного звіту (`04-flows.md` F-D6); порожньо = вимкнено. Секрет, бо репозиторій публічний |
| `CF_ACCOUNT_ID` | var | той самий, що `account_id`: чиї ліміти D1 показує звіт |
| `CF_ANALYTICS_TOKEN` | secret | API-токен Cloudflare лише з правом «Account Analytics: Read»; без нього у звіті немає лімітів D1 |
| `TELEGRAM_API_ROOT` | var | лише тести |
| `BOT_TOKEN` | secret | |
| `WEBHOOK_SECRET` | secret | випадковий рядок |
| `MONO_TOKEN` | secret | тестовий у демо |
| `LINK_SECRET` | secret | HMAC для `.ics` і запрошень |
| `DEMO_SHEET_ID` | var | demo: ID спільної таблиці з анонімними записами; порожньо = без експорту |
| `GOOGLE_SA_KEY` | secret | для Sheets: увесь JSON-файл ключа сервісного акаунта (або лише `private_key`) |
| `GOOGLE_SA_EMAIL` | secret | лише якщо в `GOOGLE_SA_KEY` сам `private_key` |

Локально — `.dev.vars` (у `.gitignore`), приклад — `.dev.vars.example` без значень.

## 13. Що змінюємо відносно RPath і чому

| Що | RPath | Тут | Чому |
|---|---|---|---|
| Ізоляція | `user_id` | `tenant_id` + ролі | бізнес із кількома людьми |
| Валідація | власний `validation.ts` | zod | менше коду, типи для Mini App |
| Дані в Mini App | власний `useApi` | TanStack Query | оптимістичні оновлення з відкатом «з коробки» |
| ID | integer | text (UUID) | атомарні batch-вставки з відомим ID |
| Демо | — | `DataSource` + синтетика | бюджет записів D1 |
| Теми | одна + акцент | 3 теми × 2 режими | бренд салону |
