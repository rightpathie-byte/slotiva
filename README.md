# Slotiva

Онлайн-запис на послуги в Telegram для салону краси, барбершопу, СТО чи клініки: бот + застосунок усередині Telegram (Mini App).

**Спробувати:** [@slotiva_bot](https://t.me/slotiva_bot). Кожен отримує власний демо-салон і може побути клієнтом, адміністратором і майстром.

> **In English.** Slotiva is a Telegram bot with a Mini App for booking appointments: online deposits, reminders, reviews, an admin panel and a schedule for every pro. The interface is in Ukrainian and English. Try the demo at [@slotiva_bot](https://t.me/slotiva_bot): you get your own sandbox salon. Stack: TypeScript, Cloudflare Workers, D1, Hono, grammY, React. The setup guide below is in Ukrainian.

| Головна | Вибір часу | Розклад | Статистика |
|---|---|---|---|
| ![Головна клієнта](docs/img/home.jpg) | ![Вибір часу](docs/img/time.jpg) | ![Розклад адміністратора](docs/img/grid.jpg) | ![Статистика](docs/img/stats.jpg) |

## Що вміє

- **Клієнт:** обирає послуги, майстра й вільний час, платить онлайн або на місці, переносить і скасовує запис, отримує нагадування, лишає відгук.
- **Адміністратор:** розклад, ручний запис, послуги, майстри, графіки, клієнти, статистика, експорт у Google Sheets. Якщо майстер захворів, записи переносяться разом.
- **Майстер:** свій розклад і сповіщення про записи.
- **Вигляд:** 3 стилі, світла й темна теми, українська та англійська.

## Як протестувати демо за 2 хвилини

1. Відкрийте [@slotiva_bot](https://t.me/slotiva_bot) і натисніть «Старт».
2. Натисніть «📅 Записатися» і запишіться на будь-яку послугу.
3. Якщо послуга з передоплатою, візьміть тестову картку `4111 1111 1111 1111`, 12/30, CVV 123. Гроші не списуються.
4. У чаті з ботом натисніть «⚙️ Увійти як адмін (демо)»: ваш запис уже в розкладі, поруч статистика й налаштування.
5. Відкрийте свій запис і натисніть «Надіслати нагадування зараз»: так виглядає нагадування клієнту.
6. Перемикач «Демо» вгорі міняє роль і нішу.

Свій демо-салон бачите лише ви. Вигадані записи, клієнти й дохід потрібні, щоб екрани не були порожні.

## Розгортання для нового замовника за 15 хвилин

Результат — окремий бот з одним справжнім салоном, без демо. 15 хвилин — наша мета: повний запуск на Cloudflare ще не вимірювали, тож уперше закладіть більше часу. Команди — для PowerShell у Windows.

**Підготуйте заздалегідь:** [Node.js](https://nodejs.org) 24, [Git](https://git-scm.com), редактор (наприклад, VS Code), Telegram і акаунт [Cloudflare](https://dash.cloudflare.com/sign-up) **замовника** з підтвердженою поштою. Картка не потрібна.

> Токени вводьте лише у свій термінал і файл `.dev.vars`. Не надсилайте їх у чат і не додавайте в Git.

### 1. Бот (2 хв)

1. У Telegram відкрийте [@BotFather](https://t.me/BotFather) → `/newbot` → назва салону → юзернейм, що закінчується на `bot`.
2. BotFather надішле токен. Він знадобиться в кроці 2.
3. Відкрийте [@userinfobot](https://t.me/userinfobot) і запишіть Telegram ID власника салону (число).

### 2. Код (3 хв)

```powershell
git clone https://github.com/rightpathie-byte/slotiva.git salon
```

```powershell
cd salon
```

```powershell
npm ci
```

```powershell
Copy-Item .dev.vars.example .dev.vars
```

Відкрийте `.dev.vars` і заповніть `BOT_TOKEN`, `WEBHOOK_SECRET` і `LINK_SECRET`. Останні два — різні випадкові рядки; цю команду запустіть двічі:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Решту рядків лишіть порожніми.

### 3. Cloudflare (2 хв)

```powershell
npx wrangler login
```

Відкриється браузер: увійдіть в акаунт **замовника** й дозвольте доступ. Потім перевірте акаунт і скопіюйте його `Account ID`:

```powershell
npx wrangler whoami
```

Створіть базу. На запитання, чи додати її в конфіг, відповідайте **ні** (`n`):

```powershell
npx wrangler d1 create salon-db
```

Скопіюйте `database_id` з відповіді.

### 4. Налаштування (2 хв)

У файлі `wrangler.jsonc` замініть:

| Поле | Значення |
|---|---|
| `name` | коротка назва латиницею, наприклад `salon-vyshnia` |
| `account_id` і `vars.CF_ACCOUNT_ID` | `Account ID` замовника |
| `d1_databases` → `database_name`, `database_id` | `salon-db` і скопійований `database_id` |
| `vars.MODE` | `production` |
| `vars.BOT_USERNAME` | юзернейм бота без `@` |
| `vars.DEMO_SHEET_ID` | порожньо: `""` |

### 5. Запуск (4 хв)

Таблиці в базі:

```powershell
npm run db:migrate:remote
```

Перше викладання. Якщо Cloudflare попросить обрати піддомен `workers.dev`, придумайте будь-який вільний:

```powershell
npm run deploy
```

У відповіді буде адреса на кшталт `https://salon-vyshnia.<піддомен>.workers.dev`. Вставте її в `PUBLIC_URL` у **двох** файлах: `wrangler.jsonc` і `.dev.vars`.

Секрети. Кожна команда попросить значення: вставте його з `.dev.vars`.

```powershell
npx wrangler secret put BOT_TOKEN
```

```powershell
npx wrangler secret put WEBHOOK_SECRET
```

```powershell
npx wrangler secret put LINK_SECRET
```

Викладіть ще раз, уже з правильною адресою, і під'єднайте бота:

```powershell
npm run deploy
```

```powershell
npm run setup:bot
```

Має з'явитися `Готово (production)`.

### 6. Салон (2 хв)

```powershell
npm run init-tenant
```

Дайте відповіді на запитання: ніша, назва, адреса, телефон, Telegram ID власника. В кінці з'явиться `✅ Салон … створено`.

### Перевірка

1. **Власник** надсилає боту `/start` (без цього бот не зможе йому писати), відкриває застосунок → «Профіль» → «Адмінка».
2. Інша людина записується через бота: власнику приходить «Новий запис».

### Після запуску, без поспіху

- **Майстри.** У новому салоні є приклади майстрів. Замініть імена, графіки й послуги: «Ще → Майстри». Зробіть це **до** того, як давати посилання клієнтам.
- **Ціни.** Перевірте: «Ще → Послуги».
- **Фото.** Адміністратор надсилає фото боту й обирає, куди його поставити: обкладинка чи майстер. До цього показується типове фото ніші.
- **Опис, адреса, координати, правила запису.** «Ще → Налаштування».
- **Оформлення бота.** У BotFather: `/setuserpic`, `/setdescription`, `/setabouttext`.
- **Передоплата.** Потрібні ФОП або юрособа й договір інтернет-еквайрингу з monobank. Бойовий токен власник вводить сам: `npx wrangler secret put MONO_TOKEN`. Потім «Ще → Налаштування → Оплата».
- **Google Sheets.** За бажанням, розділ 2 у [docs/10-setup.md](docs/10-setup.md).

Що робити, коли щось зламалося, як оновити бота й зробити копію бази: [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Скільки коштує хостинг

| | Workers Free | Workers Paid |
|---|---|---|
| Ціна | $0 | від $5 на місяць |
| Запити | 100 000 на добу | 10 млн на місяць, далі доплата |
| Час процесора на запит | 10 мс | 30 с типово |
| Повернення бази в часі | 7 днів | 30 днів |

Безкоштовного плану досить для демо й спроби. **Для справжнього салону радимо Workers Paid:** за нашими замірами частина екранів, найбільше статистика, перевищує 10 мс. Запити в замірі не обривалися, але Cloudflare цього не гарантує. Цифри звірено 2026-12-19: [ціни](https://developers.cloudflare.com/workers/platform/pricing/), [ліміти Workers](https://developers.cloudflare.com/workers/platform/limits/), [ліміти D1](https://developers.cloudflare.com/d1/platform/limits/).

## Розробка

| Команда | Що робить |
|---|---|
| `npm run dev` | Зібрати Mini App і запустити Worker локально |
| `npm run dev:webapp` | Mini App з миттєвим оновленням (API — з локального Worker'а) |
| `npm run typecheck` | Перевірка типів |
| `npm test` | Усі тести |
| `npm run db:generate` | Нова міграція зі `src/db/schema.ts` |
| `npm run db:migrate:local` | Застосувати міграції локально |
| `npm run db:migrate:remote` | Застосувати міграції на Cloudflare |
| `npm run deploy` | Зібрати Mini App і викласти Worker |
| `npm run setup:bot` | Вебхук, команди й кнопка меню бота (бере `.dev.vars`) |
| `npm run init-tenant` | Створити салон замовника (`MODE=production`) |
| `npm run media` | `assets/` → `webapp/public/media/` |

**Стек:** TypeScript · Cloudflare Workers + D1 · Hono · grammY · Drizzle · React + Vite + Tailwind · Vitest. Оплата — plata by mono.

**Документація:** [архітектура](docs/06-architecture.md), [сценарії й тексти](docs/04-flows.md), [дизайн](docs/05-design.md), [платежі](docs/07-payments.md), [якість і безпека](docs/08-quality.md), [журнал рішень](docs/00-decisions.md).
