# 10 — Стартовий пакет

`CLAUDE.md` лежить у корені проєкту. Тут — перший промпт для Claude Code і список того, що автор створює руками.

## 1. Перед першою сесією

1. Видаліть з кореня `C:\Projects\Бот Онлайн-Запису` фото, які вже розкладені по `assets\` (`Денис.jpeg`, `Ігор.jpeg`, `Максим.jpeg`, `Наталія.jpeg`, `Brytva (barbershop).jpeg`, `Derma Lab (clinic).jpeg`, `Garage 47 (sto).jpeg`, `Lumi (salon).jpeg`, `SlotivaLogo.jpeg`). У корені мають лишитися лише `CLAUDE.md`, `docs\`, `assets\`.
2. Відкрийте папку в VS Code, запустіть Claude Code в цій папці.
3. Вставте перший промпт (розділ 3).

## 2. Що створюється руками

Claude Code на кожному етапі сам скаже, коли і що зробити, крок за кроком. Список — щоб бачити все наперед.

| # | Що | Коли | Де і як | Результат (куди піде) |
|---|---|---|---|---|
| 1 | **Бот у BotFather** | Етап 1 | Telegram → @BotFather → `/newbot` → ім'я `Slotiva — онлайн-запис` → юзернейм `slotiva_bot` (запасний `slotiva_demo_bot`) | Токен → `BOT_TOKEN` (лише в `.dev.vars` і `wrangler secret put`) |
| 2 | **Репозиторій GitHub** | Етап 1 | github.com → New repository → `slotiva`, **Public**, без README | Адреса для `git remote` |
| 3 | **Cloudflare-акаунт (окремий)** | Етап 1 | dash.cloudflare.com → Sign up з окремою поштою (можна `ваша.пошта+slotiva@gmail.com`) → підтвердити пошту → Workers & Pages → обрати піддомен `*.workers.dev` | `account_id` → `wrangler.jsonc` |
| 4 | **Вхід Wrangler у правильний акаунт** | Етап 1 | PowerShell у папці проєкту: `npx wrangler logout`, потім `npx wrangler login` (у браузері — новий акаунт), перевірка `npx wrangler whoami` | Деплой не потрапить в акаунт RPath |
| 5 | **База D1** | Етап 1 | `npx wrangler d1 create slotiva-db` | `database_id` → `wrangler.jsonc` |
| 6 | **Секрети Worker'а** | Етап 1 | `WEBHOOK_SECRET`, `LINK_SECRET` — випадкові рядки (Claude Code дасть команду для генерації) → `.dev.vars` + `npx wrangler secret put …` | |
| 7 | **Тестовий токен monobank** | ✅ вже є | — | `MONO_TOKEN` на етапі 8 |
| 8 | **Google Cloud для Sheets** | Етап 7 | console.cloud.google.com → новий проєкт `slotiva` → увімкнути Google Sheets API → IAM → Service Accounts → створити (ролі не потрібні) → Keys → JSON | Увесь вміст JSON-файла → секрет `GOOGLE_SA_KEY`; файл після цього видалити |
| 9 | **Демо-таблиця Google Sheets** | Етап 7 | Краще з окремого Google-акаунта: власника таблиці видно іншим. Створити таблицю «Slotiva — демо записи» → «Надати доступ» пошті сервісного акаунта з правом редагування → «Доступ за посиланням: читач» | ID з посилання → `DEMO_SHEET_ID` у `wrangler.jsonc`; посилання — для портфоліо |
| 10 | **Ваш Telegram ID** | Етап 9 | Написати @userinfobot у Telegram | Секрет `DEV_TELEGRAM_ID` (щоденний звіт): `.dev.vars` + `npx wrangler secret put DEV_TELEGRAM_ID` |
| 10а | **Токен аналітики Cloudflare** | Етап 9, за бажанням | dash.cloudflare.com → Manage Account → Account API tokens → Create Token → Custom token → права Account · Account Analytics · Read | Секрет `CF_ANALYTICS_TOKEN` (ліміти D1 у звіті) |
| 11 | **Контакти для «Хочу такого бота»** | Етап 10 | Ваш @юзернейм у Telegram і посилання на профіль Freelancehunt (+ інші біржі, коли з'являться) | Секрет `CONTACT_LINKS` (після деплою етапу 10): `npx wrangler secret put CONTACT_LINKS`. **Зараз лише Telegram; Freelancehunt додати, коли буде акаунт** (ввести весь JSON заново) |
| 12 | **Оформлення бота в BotFather** | Етап 13 | `/setuserpic` → `assets\brand\avatar.png`; Bot Settings → Configure Mini App / Main Mini App → адреса Worker'а | Аватар, кнопка «Відкрити», `startapp`-посилання |

**Змінні середовища — повний список:** `docs/06-architecture.md` §12. Секрети ніколи не вставляються в чат — ні з Claude Code, ні тут.

## 3. Перший промпт для Claude Code

Скопіюйте весь блок у Claude Code:

```
Привіт! Починаємо новий проєкт — Slotiva, Telegram-бот + Mini App для онлайн-запису на послуги.

Прочитай CLAUDE.md у корені — там правила роботи. Уся підготовка вже зроблена: документи в docs/ (00–10), затверджений дизайн, фото демо в assets/. Код ще не написаний.

Робимо Етап 1 «Каркас і перший деплой» з docs/09-build-plan.md. Прочитай лише розділи, вказані в цьому етапі.

Додатково на цьому етапі:
- Проєкт RPath зроблений на тому самому стеку. Можеш читати звідти src/core/crypto.ts, src/core/log.ts, src/api/initData.ts, src/db/batch.ts, tests/helpers/d1.ts і конфіги як зразок (лише читати, нічого там не змінювати; .dev.vars не відкривати).
- Цей проєкт живе на ОКРЕМОМУ Cloudflare-акаунті. Додай account_id у wrangler.jsonc і перед будь-яким деплоєм перевіряй npx wrangler whoami.
- Перевір у документації Cloudflare, чи доступний Rate Limiting binding на безкоштовному плані, і запиши висновок у CHANGELOG.md.

Спершу коротко опиши план етапу і дочекайся мого «ок». Усе, що мені треба зробити руками (BotFather, Cloudflare, GitHub, секрети), веди по одному кроку. В кінці етапу — звіт і чек-лист перевірки за форматом із CLAUDE.md.
```

## 4. Наступні сесії

Кожен наступний етап — нова сесія (`/clear` перед нею). Промпти для етапів 2–13 — у `docs/PROMPTS.md`: копіюєте блок потрібного етапу і вставляєте в Claude Code.
