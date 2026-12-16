# Slotiva

Telegram-бот `@slotiva_bot` + Mini App для онлайн-запису на послуги (салон, барбершоп, СТО, клініка).
Документація — у `docs/`, правила роботи — `CLAUDE.md`.

> Чернетка. Повна інструкція «розгорнути за 15 хвилин» — на етапі 13.

## Команди

| Команда | Що робить |
|---|---|
| `npm install` | Встановити залежності |
| `npm run dev` | Зібрати Mini App і запустити Worker локально |
| `npm run dev:webapp` | Mini App з hot reload |
| `npm run typecheck` | Перевірка типів |
| `npm test` | Тести |
| `npm run deploy` | Зібрати Mini App і задеплоїти Worker (спершу `npx wrangler whoami`!) |
| `npm run setup:bot` | Вебхук, команди й кнопка меню бота (бере `.dev.vars`) |

## Налаштування

1. `.dev.vars.example` → `.dev.vars`, заповнити значення (файл не комітиться).
2. Секрети Worker'а: `npx wrangler secret put BOT_TOKEN`, `npx wrangler secret put WEBHOOK_SECRET`.
3. `account_id` і `database_id` — у `wrangler.jsonc`.
