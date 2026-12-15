# 09 — План збірки

12 етапів для Claude Code. **Один етап = одна сесія** (`/clear` між етапами, як у RPath). Перед етапом Claude Code показує план і чекає «ок»; після — звіт, чек-лист ручної перевірки, запис у `CHANGELOG.md`, коміт.

Позначки в «Готово, коли…»: функції з `02-prd.md` (C-, A-, M-, D-, S-), тести з `08-quality.md` (SL-, OV-, RU-, PR-, JB-, PA-, AC-, DM-, TX-, DS-), граничні випадки з `04-flows.md` (E-).

## Відхилення від запропонованого порядку

Порядок «каркас → БД → бот → Mini App → адмінка → оплата → нагадування → демо → полірування → деплой» збережено, з двома змінами:

1. **Деплой на `workers.dev` — з етапу 1, а не в кінці.** Telegram відкриває Mini App лише за `https://`-адресою, тож перевіряти кожен етап на телефоні найпростіше на справжньому Worker'і. Останній етап — це вже не «перший деплой», а підготовка до передачі замовнику.
2. **Каркас демо-режиму — з етапу 2.** Створення пісочниці на відвідувача і `DataSource` закладаються одразу, інакше на етапі 10 довелося б переписувати репозиторії. На етапі 10 додаються синтетика, скидання й демо-інтерфейс.

## Огляд

| # | Етап | Головний результат | Обсяг |
|---|---|---|---|
| 1 | Каркас і перший деплой | Бот відповідає, Mini App відкривається в темі | S |
| 2 | База і доменна логіка | Схема, міграція, слоти, правила, пресети | L |
| 3 | API клієнта | Запис через API з захистом від подвійного запису | M |
| 4 | Бот | Команди, контакт, тексти uk/en | S |
| 5 | Mini App клієнта | Повний запис на телефоні | L |
| 6 | Адмінка і майстер | Розклад, ручний запис, каталог, графіки | L |
| 7 | Статистика, налаштування, Sheets | Цифри, стиль, експорт | M |
| 8 | Оплата | Передоплата mono, вебхук, звірка, повернення | M |
| 9 | Нагадування і черга | Нагадування, відгуки, дайджест, звіт розробнику | M |
| 10 | Демо-режим | Пісочниці, синтетика, перемикачі | M |
| 11 | Полірування | Анімації, стани, граничні випадки, швидкість | M |
| 12 | Передача і продакшн | README на 15 хв, режим production, BotFather | S |

S ≈ 1 сесія, M ≈ 1–2, L ≈ 2–3.

---

## Етап 1. Каркас і перший деплой

**Мета.** Порожній, але робочий продукт у Telegram: бот відповідає, Mini App відкривається з правильною темою, CI зелений.

**Читати:** `CLAUDE.md`, `06-architecture.md` §2–3, §8.1, §12; `05-design.md` §2.6.

**Файли.**
- `package.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc` (assets + `run_worker_first`, cron `* * * * *`, D1, observability), `drizzle.config.ts`, `.gitignore`, `.dev.vars.example`
- `src/index.ts`, `src/env.ts`, `src/core/crypto.ts`, `src/core/log.ts` (з RPath)
- `src/bot/index.ts` — лише `/start` з кнопкою Mini App
- `webapp/` — Vite + React + Tailwind, `theme/tokens.css` (тема Пудра, світла/темна), `lib/telegram.ts` (`ready`, `expand`, кольори шапки й нижньої панелі)
- `scripts/setup-bot.ts` — `setWebhook` з `secret_token`, `setMyCommands` (uk/en), кнопка меню
- `.github/workflows/ci.yml` — typecheck, test, audit, gitleaks
- `README.md` (чернетка: команди)

**Автор робить руками:** створює бота в BotFather; входить у новий Cloudflare-акаунт через `npx wrangler login`; створює D1 (`npx wrangler d1 create slotiva-db`); вводить секрети (`BOT_TOKEN`, `WEBHOOK_SECRET`); створює публічний репозиторій на GitHub. Повний список — `10` (стартовий пакет).

**Готово, коли…**
- [ ] `npm run typecheck` і `npm test` зелені; CI на GitHub зелений
- [ ] `npm run deploy` публікує Worker на `*.workers.dev`
- [ ] `/start` у Telegram → MSG-START з кнопкою; кнопка відкриває Mini App
- [ ] Mini App: фон, шапка й нижня панель Telegram у кольорах теми Пудра; перемикання світла/темна в Telegram змінює тему без перезапуску
- [ ] Перевірено, чи доступний Rate Limiting binding на Free-плані; висновок записано в `CHANGELOG.md`

---

## Етап 2. База і доменна логіка

**Мета.** Уся схема бази, чиста бізнес-логіка з тестами, пресети чотирьох ніш, режими demo/production.

**Читати:** `02-prd.md` §3–5; `06-architecture.md` §4–6, §9; `08-quality.md` §2.1, 2.3, 2.4.

**Файли.**
- `src/db/schema.ts`, `migrations/0000_init.sql`, `src/db/client.ts`, `src/db/batch.ts`, `src/db/repos/*` (tenants, catalog, bookings, clients, jobs, invites — з обов'язковим `tenantId`)
- `src/core/time.ts`, `src/core/slots.ts`, `src/core/rules.ts`, `src/core/pricing.ts`, `src/core/ids.ts`, `src/core/money.ts`
- `src/presets/{salon,barbershop,sto,clinic}.ts` + `index.ts` — каталог, графіки, тексти салону, тема за замовчуванням
- `src/data/source.ts` — інтерфейс `DataSource`, `ProductionSource`, `DemoSource` (поки без синтетики: каталог із пресету, копіювання при першому редагуванні)
- `shared/types.ts` — enum-и статусів, коди помилок, базові DTO
- `tests/helpers/d1.ts` (з RPath, + лічильник записаних рядків для DM-06), `tests/slots.test.ts`, `tests/rules.test.ts`, `tests/pricing.test.ts`, `tests/time.test.ts`

**Готово, коли…**
- [ ] Міграція застосовується локально й на віддалену D1
- [ ] Тести SL-01…13, SL-15, RU-01…06 (на рівні `core/rules`), PR-01…04, AC-10 зелені
- [ ] Пресети: по 4 майстри, 10–14 послуг у 3–4 категоріях, графіки з перервами; назви й тексти uk/en; дані правдоподібні
- [ ] `DemoSource` віддає каталог пресету без записів у D1; перша зміна копіює його рівно один раз (DM-05)

---

## Етап 3. API клієнта

**Мета.** Усе, що потрібно клієнту, доступне через API з перевіркою initData, ізоляцією і захистом від подвійного запису.

**Читати:** `06-architecture.md` §7.1–7.2, §9.3–9.4; `04-flows.md` §6 (E1, E7, E9, E16); `08-quality.md` §2.2, 2.7, §3.

**Файли.**
- `src/api/index.ts` (auth middleware з `verifyInitData`, визначення tenant і ролей, обробник помилок, rate limit), `src/api/errors.ts`, `src/api/client.ts`
- `src/api/schemas.ts` або zod-схеми в `shared/types.ts`
- `src/core/ics.ts` + `GET /ics/:id`
- `tests/bookings.test.ts`, `tests/access.test.ts`, `tests/api-client.test.ts`

**Готово, коли…**
- [ ] Ендпоінти з `06` §7.2 (крім оплати) працюють; в демо перший запит створює пісочницю з ролями відвідувача
- [ ] Умовна вставка запису: OV-01…08 зелені; `SLOT_TAKEN` повертає 3 альтернативи
- [ ] AC-01…06, AC-08 зелені
- [ ] Ліміти клієнта повертають правильні коди (RU-01…05 на рівні API)
- [ ] `.ics` відкривається і додає подію в календар iPhone/Android

---

## Етап 4. Бот

**Мета.** Бот з усіма командами, контактом, мовою й текстами з `04-flows.md`; надійне надсилання.

**Читати:** `03-brand.md` §4; `04-flows.md` §0–1, F-C1, F-C7, E11, E19; `06-architecture.md` §8.2.

**Файли.**
- `src/bot/index.ts`, `src/bot/handlers/{start,contact,lang,help,fallback,callbacks}.ts`, `src/bot/keyboards.ts`, `src/bot/send.ts`
- `src/texts/{uk,en,i18n}.ts` — повідомлення бота з ключами `msg.*`
- `scripts/setup-bot.ts` — опис і короткий опис uk/en (`03-brand.md` §2), команди за мовами
- `tests/bot.test.ts`, `tests/texts.test.ts`

**Готово, коли…**
- [ ] `/start`, `/book`, `/my`, `/lang`, `/help`, `/admin` (demo) і deep links з `04-flows.md` §1 працюють
- [ ] Контакт зберігається лише якщо `contact.user_id == from.id`
- [ ] Довільний текст → E19; заблокований бот → `bot_blocked` (JB-06 на рівні `send.ts`)
- [ ] TX-01, TX-02 зелені; тексти збігаються з `04-flows.md` дослівно
- [ ] Опис бота й команди показуються українською та англійською залежно від мови Telegram

---

## Етап 5. Mini App клієнта

**Мета.** Клієнт проходить запис від головної до «Готово» на телефоні, в усіх трьох темах, двома мовами.

**Читати:** `05-design.md` (усе); `04-flows.md` F-C1…F-C6, F-C8, E8, E16, E17; полотно дизайну (артборди B і D/E/F).

**Файли.**
- `webapp/src/theme/` — токени 3 тем × 2 режими, шрифти `@fontsource` з лінивим завантаженням, `applyTelegramTheme.ts`
- `webapp/src/components/` — Button, MainButton, Card, TicketCard, ServiceTile, ServiceRow, MasterCard, DayStrip, MonthSheet, SlotChip, QuickSlots, SummaryRow, StatusBadge, Toast, BottomSheet, Skeleton, EmptyState
- `webapp/src/screens/client/` — Onboarding, Home, Services, Master, Time, Contact, Confirm, Success, MyBookings, Review, Profile
- `webapp/src/api/` (TanStack Query), `webapp/src/lib/{telegram,format,draft}.ts`, `webapp/src/texts/{uk,en}.ts`, `webapp/src/routes.tsx`
- `scripts/optimize-media.ts` → `webapp/public/media/<preset>/*.webp`
- `tests/design.test.ts`, `tests/format.test.ts`

**Готово, коли…**
- [ ] C-01…C-06, C-09 (без оплати), C-11, C-12, C-13 виконані за критеріями PRD
- [ ] Запис від `/start` до MSG-BOOKED ≤ 60 с на телефоні
- [ ] Нативні `MainButton` і `BackButton`, вібровідгук за `05-design.md` §9
- [ ] Чернетка запису переживає закриття Mini App (E8); застаріла сесія → екран E16
- [ ] DS-01…03, TX-03, TX-04 зелені
- [ ] Ручний чек-лист `08` §5.2 пункти 1–8, 12, 13, 15, 17, 23, 24, 29 — на iPhone і Android

---

## Етап 6. Адмінка і майстер

**Мета.** Власник керує салоном з телефона; майстер бачить свій день.

**Читати:** `02-prd.md` §6.2–6.3; `04-flows.md` §3–4, E2, E3, E10, E20, E21; `05-design.md` §7 (адмін); `06-architecture.md` §7.3–7.4.

**Файли.**
- `src/api/admin/{schedule,bookings,catalog,hours,clients}.ts`, `src/api/master.ts`, invites
- `webapp/src/screens/admin/` — Schedule (Стрічка, Сітка, Тиждень), BookingSheet, NewBooking, Services, Masters, Hours, TimeOff, Unavailable (майстер хворий), Clients, ClientCard
- `webapp/src/screens/master/MasterDay.tsx`
- Сповіщення адміну й майстру (MSG-ADM-*, MSG-M-*) — надсилання одразу після подій
- `tests/admin.test.ts`
- Поле «Адреса англійською» в налаштуваннях салону (рішення 56)

**Готово, коли…**
- [ ] A-01…A-08, A-12, M-01, M-02 (крім дайджесту) виконані за PRD
- [ ] «Майстер не може працювати»: передача й скасування, повідомлення клієнтам, виняток у графіку (E2)
- [ ] Зміна графіка з записами блокується з поясненням (E20); конфлікт версій (E21)
- [ ] AC-03, AC-04, AC-07 зелені
- [ ] Чек-лист `08` §5.2 пункти 18, 19, 22

---

## Етап 7. Статистика, налаштування, Google Sheets

**Мета.** Власник бачить цифри, налаштовує правила й стиль, записи йдуть у таблицю.

**Читати:** `02-prd.md` A-09…A-11; `05-design.md` §7 (Статистика, Налаштування), §2.1; `06-architecture.md` §11.

**Файли.**
- `src/core/stats.ts`, `src/api/admin/{stats,settings,sheets}.ts`
- `src/integrations/sheets.ts` (JWT RS256 через WebCrypto, кеш токена в Cache API)
- `webapp/src/screens/admin/{Stats,Settings,StylePicker,SheetsConnect}.tsx`, `components/{StatCard,BarChart}.tsx`
- `tests/stats.test.ts`, `tests/sheets.test.ts` (мок fetch)

**Готово, коли…**
- [ ] A-09: показники й порівняння з попереднім періодом збігаються з ручним розрахунком у тесті
- [ ] A-11: зміна стилю перемальовує Mini App за ≤ 250 мс; правила впливають на слоти одразу
- [ ] A-10: запис з'являється в таблиці ≤ 1 хв; зміна статусу оновлює той самий рядок; помилки повторюються й не ламають запис
- [ ] Чек-лист `08` §5.2 пункти 20, 21

---

## Етап 8. Оплата

**Мета.** Передоплата і повна оплата через plata by mono з повною надійністю.

**Читати:** `07-payments.md` (усе); `04-flows.md` F-C3, E4, E5; `08-quality.md` §2.6.

**Файли.**
- `src/pay/{provider,mono,webhook,reconcile}.ts`, `src/core/crypto.ts` (`derToRawEcdsa`), `src/core/pricing.ts` (доповнити)
- `src/scheduler/index.ts` — черга `scheduled_jobs` (каркас `queue.ts` є з етапу 7, поки лише `sheets_sync`) + завдання `expire_payment`
- `POST /api/bookings/:id/pay`, `GET /api/bookings/:id/payment`, `GET /pay/return`
- `webapp/src/screens/client/PayWait.tsx`, доповнити Confirm; група «Оплата» в `screens/admin/Settings.tsx` (рішення 68)
- `tests/payments.test.ts`

**Автор робить руками:** `MONO_TOKEN` (тестовий) у `.dev.vars` і `wrangler secret put`.

**Готово, коли…**
- [ ] C-07 за PRD; PA-01…12 зелені
- [x] Перевірено в тестовому середовищі mono: вебхуки приходять; чи працюють повернення — висновок у `CHANGELOG.md`, за потреби увімкнено імітацію в демо (`07` §3.1)
- [ ] Чек-лист `08` §5.2 пункти 9, 10

---

## Етап 9. Нагадування і черга

**Мета.** Усе, що відбувається за часом: нагадування, відгуки, дайджест, автостатуси, звірка, звіт розробнику.

**Читати:** `06-architecture.md` §8.3; `04-flows.md` F-C4, F-C6, MSG-M-DIGEST, E12–E14, E22; `08-quality.md` §2.5, §4 (моніторинг).

**Файли.**
- `src/scheduler/jobs/{reminder,review,digest,devReport,autoComplete}.ts`
- Створення/скасування завдань у `src/db/repos/bookings.ts` при записі, перенесенні, скасуванні
- Обробка відповідей на нагадування й відгук у боті (`callbacks.ts`, `review.ts`, `bot_state`)
- `tests/jobs.test.ts`

**Готово, коли…**
- [ ] C-08, C-10, M-02 (дайджест) за PRD; JB-01…10 зелені
- [ ] Нагадування приходять із запізненням ≤ 2 хв
- [ ] Щоденний звіт приходить на `DEV_TELEGRAM_ID` о 09:00 за Києвом
- [ ] Чек-лист `08` §5.2 пункти 14, 16

---

## Етап 10. Демо-режим

**Мета.** Замовник за 2 хвилини пробує все як клієнт, адмін і майстер; демо вміщується в ліміти Cloudflare.

**Читати:** `02-prd.md` §6.4; `04-flows.md` §5; `06-architecture.md` §5; `08-quality.md` §2.8, §3.4.

**Файли.**
- `src/core/demo/synthetic.ts`, доповнити `DemoSource` (синтетика, `demo_overrides`), ледаче скидання, `src/scheduler/jobs/demoCleanup.ts`
- `src/api/demo.ts`, `POST /api/admin/bookings/:id/remind-now`
- `webapp/src/components/RoleSwitcher.tsx`, демо-плашки, «Хочу такого бота», «Скинути демо»
- Зміна ніші в налаштуваннях (рішення 68)
- Глобальний денний ліміт пісочниць
- `tests/demo.test.ts`

**Готово, коли…**
- [ ] D-01…D-06 за PRD; DM-01…07 зелені; DM-06 (бюджет ≤ 80 рядків) зелений
- [ ] Адмінка демо-салону «жива»: завантаженість ~60%, статистика за 30 днів, відгуки
- [ ] Перемикач ролей і ніш працює за ≤ 2 с; у кожній ніші свої фото, тексти, іконки, тема
- [ ] Чек-лист `08` §5.2 пункти 11, 27, 28

---

## Етап 11. Полірування

**Мета.** Рівень готового SaaS-продукту: нічого «сирого».

**Читати:** `05-design.md` §8–9; `04-flows.md` §6 (усі E); `08-quality.md` §5; `02-prd.md` §1 (метрики).

**Робота.**
- Анімації й вібровідгук за `05` §9, `prefers-reduced-motion`
- Скелетони, порожні стани й помилки на кожному екрані; офлайн-банер (E17)
- Прохід по всіх E1–E22 з перевіркою
- Швидкість: розділення бандла (адмінка й шрифти окремими чанками), перше відкриття ≤ 2 с на 4G, `chunkReload` (R10)
- Заголовки безпеки й CSP (`08` §3.5)
- Вичитка всіх текстів uk/en; довгі імена й назви (обрізання «…»)

**Готово, коли…**
- [ ] Повний ручний чек-лист `08` §5 на iPhone і Android, усі 6 комбінацій тем — без ❌
- [ ] Метрики `02-prd.md` §1 виконані
- [ ] Жодних «undefined», «NaN», англійських системних помилок, порожніх екранів

---

## Етап 12. Передача і продакшн-режим

**Мета.** Бота можна розгорнути для реального замовника за 15 хвилин; демо оформлене для портфоліо.

**Читати:** `06-architecture.md` §4, §12; `07-payments.md` §2, §12; `11-portfolio.md`.

**Файли.**
- `scripts/init-tenant.ts` — салон із пресету, назва, адреса, адміни
- `README.md` — огляд, скріншоти, стек, «Як протестувати демо за 2 хвилини», «Розгортання для нового замовника за 15 хвилин» (свій бот, Cloudflare, D1, секрети, токен оплати, `init-tenant`), команди, ліміти безкоштовного плану
- `docs/OPERATIONS.md` — що робити при ризиках R1–R15
- BotFather: аватар (`assets/brand/avatar.png`), опис, Main Mini App, команди
- Перевірка `MODE=production` на окремому тестовому боті

**Готово, коли…**
- [ ] Свіжий тестовий бот у `MODE=production` розгорнуто за README ≤ 15 хв людиною, яка робить це вперше
- [ ] AC-06 зелений; у продакшні немає перемикачів ролей, пісочниць і демо-плашок
- [ ] Демо-бот `@slotiva_bot` має аватар, опис uk/en, кнопку меню, команди
- [ ] Матеріали для портфоліо (`11-portfolio.md`) підготовлені: скріншоти, відео, тексти
