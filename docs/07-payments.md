# 07 — Платежі

Документацію monobank acquiring і Telegram Payments звірено 14.12.2026. Посилання — в кінці.

## 1. Як це роблять професіонали (принципи, яких тримаємось)

1. **Рахунок створює лише сервер.** Сума береться з бази, а не з запиту клієнта.
2. **Джерело правди — підписаний вебхук провайдера.** Повернення клієнта на `redirectUrl` нічого не доводить і статус не змінює.
3. **Підпис перевіряється завжди.** Без валідного підпису — 401, жодних змін.
4. **Ідемпотентність.** Той самий вебхук може прийти кілька разів і в будь-якому порядку; повтор не змінює стан вдруге.
5. **Звірка.** Якщо вебхук не прийшов, сервер сам питає статус у провайдера: з екрана очікування, з cron і в момент закінчення утримання слоту.
6. **Гроші — цілі копійки.** Жодних дробових чисел.
7. **Повернення — через API провайдера**, з унікальним `extRef`, лише одне активне на платіж.
8. **Карткових даних ми не бачимо взагалі** — оплата відбувається на сторінці провайдера.
9. **Провайдер за інтерфейсом.** Бізнес-логіка не знає, який банк під капотом.

## 2. Рішення

| Питання | Рішення | Чому |
|---|---|---|
| Основний провайдер | **plata by mono** (monobank acquiring) | Популярний в Україні, простий API, безкоштовне тестове середовище для всіх клієнтів банку |
| Тип оплати | `debit` (списання одразу) | `hold` (утримання до 9 днів) ускладнює логіку; передоплата за запис — звичайне списання |
| Утримання слоту | 15 хв, `validity` рахунку = 900 с | Слот не блокується довше, ніж живе рахунок |
| Демо | Тестовий токен — оплата працює повністю, без реальних грошей | `00-decisions.md` #17 |
| Замовнику | Свій бойовий токен у `MONO_TOKEN` (потрібен ФОП/юрособа і договір еквайрингу) | README |
| Інші провайдери | Адаптер з єдиним інтерфейсом; LiqPay, WayForPay, Telegram Payments — у версії 2 під замовника | |

## 3. plata by mono — що використовуємо

Базова адреса `https://api.monobank.ua`, заголовок `X-Token: <MONO_TOKEN>`.

| Операція | Запит | Що передаємо / отримуємо |
|---|---|---|
| Створити рахунок | `POST /api/merchant/invoice/create` | `amount` (копійки), `ccy: 980`, `merchantPaymInfo: { reference: <paymentId>, destination: "Передоплата: {послуги}, {дата} {час}" }`, `redirectUrl`, `webHookUrl`, `validity: 900`, `paymentType: "debit"` → `invoiceId`, `pageUrl` |
| Статус рахунку | `GET /api/merchant/invoice/status?invoiceId=` | `status`, `amount`, `ccy`, `finalAmount`, `modifiedDate`, `failureReason`, `errCode` |
| Повернення | `POST /api/merchant/invoice/cancel` | `invoiceId`, `amount` (часткове — підтримується), `extRef` → `status: processing/success/failure` |
| Анулювати неоплачений | `POST /api/merchant/invoice/remove` | `invoiceId` → після цього клієнт не зможе оплатити |
| Публічний ключ підпису | `GET /api/merchant/pubkey` | base64 ECDSA-ключ; кешуємо |

**Статуси mono:** `created`, `processing`, `hold`, `success`, `failure`, `reversed`, `expired`.

Що важливо з документації:
- Вебхук приходить на кожну зміну статусу, **крім `expired`** для звичайного рахунку. Тому протермінування ми визначаємо самі (cron) і анулюємо рахунок через `remove`.
- **Порядок доставки не гарантовано** — актуальним вважається статус з найбільшим `modifiedDate`.
- Якщо наш сервер не відповів `200`, mono повторює вебхук **до 3 разів**.
- `GET status` не рекомендовано як основний механізм — лише для звірки.

### 3.1 Тестове середовище

- Тестовий токен — на `api.monobank.ua`, доступний усім клієнтам банку, без ФОП і терміналу.
- Підходить **будь-який номер картки, що проходить перевірку Луна**, будь-який термін і CVV.
- Якщо ввести справжню картку — оплата пройде, але гроші не авторизуються.
- Для демо-плашки: `{test_card}` = **4111 1111 1111 1111 · 12/30 · 123**.
- **Перевірено 16.12.2026:** у тесті працюють і вебхуки (з підписом), і повернення (`cancel` одразу відповідає `success`, потім вебхук `reversed`). Імітація повернення в демо не потрібна.

## 4. Інтерфейс провайдера (`src/pay/provider.ts`)

```ts
export type PayStatus = "created" | "processing" | "success" | "failure" | "expired" | "reversed";

export interface ProviderInvoice { providerInvoiceId: string; pageUrl: string }

export interface ProviderState {
  providerInvoiceId: string;
  status: PayStatus;
  amountMinor: number;
  finalAmountMinor: number;   // після повернень
  ccy: number;
  modifiedAt: number;         // unix ms — для відкидання застарілих подій
  failureReason?: string;
}

export interface PaymentProvider {
  readonly id: "mono" | "liqpay" | "wayforpay" | "telegram";
  readonly capabilities: { refund: boolean; partialRefund: boolean; cancelInvoice: boolean; webhook: boolean };
  createInvoice(input: {
    paymentId: string; amountMinor: number; description: string;
    redirectUrl: string; webhookUrl: string; validitySec: number;
  }): Promise<ProviderInvoice>;
  getStatus(providerInvoiceId: string): Promise<ProviderState>;
  refund(providerInvoiceId: string, amountMinor: number, extRef: string): Promise<{ status: "processing" | "success" | "failure" }>;
  cancelInvoice(providerInvoiceId: string): Promise<void>;
  /** Перевіряє підпис і повертає нормалізований стан. Невалідний підпис → { ok: false }. */
  parseWebhook(rawBody: string, headers: Headers): Promise<{ ok: true; state: ProviderState } | { ok: false }>;
}
```

Вибір реалізації — `PAYMENT_PROVIDER` з env. Решта коду (`core/`, `api/`, `scheduler/`) працює лише з цим інтерфейсом і з нормалізованими статусами.

| Провайдер | Статус | Особливості |
|---|---|---|
| mono | MVP | повний набір можливостей |
| LiqPay | v2 | чекаут + callback з підписом; повернення через API |
| WayForPay | v2 | сторінка оплати + `serviceUrl` з підписом; повернення через API |
| Telegram Payments | v2 | оплата всередині Telegram через провайдера з BotFather; мінімум **41,22 грн**; бот мусить відповісти на `pre_checkout_query` **за 10 с**; **API повернень немає** (`capabilities.refund = false` → повернення вручну адміном) |

Перед реалізацією LiqPay/WayForPay — звірити схему підпису з їх актуальною документацією.

## 5. Модель статусів

### 5.1 Платіж (`payments.status`)

```
created ──► processing ──► success ──► reversed (повне повернення)
   │             │             └──► success + refunded_minor > 0 (часткове)
   │             └──► failure
   └──► expired (наш cron: hold_until минув і провайдер не повідомив success)
```

Мапінг mono → наш: `created→created`, `processing→processing`, `hold→processing` (не використовуємо, але безпечно), `success→success`, `failure→failure`, `reversed→reversed`, `expired→expired`.

Дозволені переходи (усі інші — ігноруються з логом):

| З | В |
|---|---|
| created | processing, success, failure, expired |
| processing | success, failure, expired |
| failure | success *(повторна спроба на тій самій сторінці оплати)* |
| expired | success *(пізня оплата, E5)* |
| success | reversed |

### 5.2 Запис ↔ платіж

| Подія | Запис (`bookings.status`) | Дії |
|---|---|---|
| Клієнт натиснув «Оплатити» | `pending_payment`, `hold_until = now + 15 хв` | створити `payments(created)` + рахунок; завдання `expire_payment` на `hold_until` |
| `success` до `hold_until` | `confirmed` (або `pending_approval`, якщо ручне підтвердження) | MSG-BOOKED, MSG-ADM-PAID, нагадування, Sheets |
| `failure` | лишається `pending_payment` | MSG-PAY-FAIL; кнопка «Спробувати ще раз» відкриває той самий `pageUrl` (поки рахунок живий) |
| `hold_until` минув | спершу `getStatus`; якщо не `success` → `remove` рахунку, запис `expired` | MSG-PAY-EXPIRED |
| `success` після `expired` (E5) | слот вільний → `confirmed`; зайнятий → лишається `expired` | інакше автоповернення + повідомлення з `04-flows.md` E5 |
| Скасування до дедлайну / салоном / хвороба майстра | `cancelled_*` | повне повернення |
| Пізнє скасування клієнтом / неявка | `cancelled_client` / `no_show` | без повернення |
| Перенесення | без змін | платіж переходить на той самий запис (запис не перестворюється) |

«Оплачу на місці» — лише після `failure`, лише в режимі передоплати і не для клієнта понад поріг неявок (рішення 76): `POST /api/bookings/:id/pay-onsite` або кнопка бота → `confirmed` (чи `pending_approval`), `payment_mode = onsite`, рахунок анулюється через `remove`.

## 6. Вебхук (`POST /pay/mono/webhook`)

Кроки — суворо в такому порядку:

1. **Тіло як текст** (`await c.req.text()`), до будь-якого парсингу.
2. **Підпис.** Заголовок `X-Sign` (base64). Публічний ключ — з кешу (Cache API, 24 год), за відсутності — `GET /api/merchant/pubkey`.
   - ключ: base64 → PEM → DER (SPKI) → `crypto.subtle.importKey("spki", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])`;
   - підпис mono — **ASN.1 DER**, а WebCrypto чекає **сирий r‖s (64 байти)** → конвертувати (`core/crypto.ts: derToRawEcdsa`, з тестом);
   - `crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rawSig, bodyBytes)`;
   - не пройшов → один раз перечитати ключ (ротація) і перевірити ще раз → знову ні → **401**, лог без тіла.
3. **Парсинг** JSON → `ProviderState`. Платіж за `invoiceId` не знайдено → 200 + лог (не наш рахунок).
4. **Ідемпотентність:** `INSERT OR IGNORE INTO payment_events(event_key)` з ключем `invoiceId:modifiedDate:status`. Нічого не вставилось → 200 (вже оброблено).
5. **Застарілість:** `modifiedAt < payments.provider_modified_at` → 200 без змін. Однаковий час — вирішує таблиця переходів §5.1 (рішення 75).
6. **Сума:** для `success` перевірити `amount == amount_minor` і `ccy == 980`. Не збігається → платіж `failure` з поміткою, лог-тривога, адміну повідомлення. Запис не підтверджується.
7. **Перехід** — функція `applyPaymentState(payment, state)` (спільна з звіркою, розділ 7): умовні `UPDATE … WHERE status = :expected` в одному `batch`, завдання в `scheduled_jobs`.
   Збій посередині → ключ події видаляється, відповідь 500: повтор від mono обробляється як новий.
8. **Відповідь 200** одразу; повідомлення в Telegram — через `ctx.waitUntil`, щоб не затримувати відповідь.

`webHookUrl` = `${PUBLIC_URL}/pay/mono/webhook`. Секрет у шляху не потрібен — захищає підпис.

## 7. Звірка (якщо вебхук не прийшов)

| Де | Умова | Дія |
|---|---|---|
| `GET /api/bookings/:id/payment` (полінг з S-PAY-WAIT, раз на 3 с) | платіж не фінальний і `last_checked_at` старший за 5 с | `getStatus` → `applyPaymentState` |
| Cron, щохвилини | `created/processing` старші за 2 хв, `last_checked_at` старший за 1 хв | ≤ 5 платежів за запуск |
| Завдання `expire_payment` | настав `hold_until` | `getStatus`; не `success` → `cancelInvoice` + `expired`. mono не відповідає → ще спроби щохвилини, через 5 хв запис звільняється |
| Повернення в `processing` | щохвилини, ≤ 5 | `getStatus` → `reversed` або `finalAmount` зменшився |

Запити до mono з 429 → пропустити до наступного запуску cron.

## 8. Повернення

**Коли автоматично:** скасування клієнтом до дедлайну; скасування салоном; «майстер не може працювати»; оплата прийшла, а слот уже зайнятий (E5). **Ніколи автоматично:** пізнє скасування клієнтом, неявка.

**Як:**
1. `payments.refund_status = 'requested'` (умовно, лише якщо `null` — захист від подвійного повернення).
2. `refund(invoiceId, amountMinor, extRef = "rf_<paymentId>_<n>")`.
3. `processing` → чекати вебхук `reversed` або звірку; `success` → `refund_status = 'done'`, `refunded_minor`; `failure` → `refund_status = 'failed'`, адміну: «Не вдалося автоматично повернути {amount} для {client}. Поверніть вручну в кабінеті monobank.»
4. Клієнту — текст з `04-flows.md` (MSG-CANCELLED тощо). Адміну — MSG-ADM-REFUND, якщо про повернення ще не сказало повідомлення про скасування.
5. Немає відповіді → cron через 2 хв спершу питає статус і лише тоді повторює під наступним `extRef`.

**Візит до кількох майстрів (рішення 114).** Рахунок один, `payments.booking_id` — перший запис візиту. Оплачено → підтверджуються всі; не оплачено вчасно → звільняються всі; оплата запізнилась, а хоч один час зайнятий → скасовується весь візит і повертається вся сума. Скасували одну послугу вчасно → повертається її частка: `refund_due_minor` росте, повторне скасування доповертає решту, разом ніколи не більше сплаченого.

Поля в `payments`: додати `refund_status` (`null/requested/processing/done/failed`), `refund_ext_ref`, `provider_modified_at`.

## 9. Суми

| Режим | Сума рахунку |
|---|---|
| Передоплата фіксована | `min(prepayValue, total)` |
| Передоплата % | `ceil(total × % / 100)`, округлено **вгору до цілої гривні**; мінімум 1 грн; не більше `total` |
| Повна оплата | `total` |
| Обов'язкова передоплата для «ненадійного» клієнта (C-13), а режим салону «на місці» | 30% від суми (константа в налаштуваннях) |

Кілька майстрів: сума рахується від вартості всього візиту й ділиться між записами пропорційно цінам, цілими гривнями (`splitPrepay`).

Розрахунок — чиста функція `core/pricing.ts` з тестами. Сума фіксується в записі й платежі на момент створення (E9).

## 10. Повернення клієнта з оплати

Сторінка оплати відкривається через `Telegram.WebApp.openLink(pageUrl)`. Після оплати mono веде на `redirectUrl` = `${PUBLIC_URL}/pay/return?b=<bookingId>&l=<мова>` — проста сторінка Worker'а «Перевіряємо оплату. Поверніться в Telegram» (mono веде сюди і після відмови, рішення 77) з кнопкою `https://t.me/<BOT_USERNAME>?start=bk_<bookingId>`. Mini App тим часом сама показує результат через полінг (S-PAY-WAIT), тож повертатися вручну не обов'язково.

Після налаштування Main Mini App у BotFather (етап 14) кнопка стане `?startapp=done_<bookingId>` і відкриватиме застосунок одразу.

## 11. Безпека платежів

- `MONO_TOKEN` — лише секрет Worker'а / `.dev.vars`; ніколи в коді, логах, чаті.
- Не логувати тіло вебхука повністю: лише `invoiceId`, `status`, `modifiedDate`.
- Ліміт: не більше 1 нового рахунку на запис за 10 с і 5 рахунків на запис загалом.
- `redirectUrl` і параметри повернення статус не змінюють.
- Тести (`08-quality.md`): валідний/невалідний підпис, DER→raw, повтор вебхука, події не по порядку, невідповідність суми, пізня оплата, подвійне повернення.

## 12. Тестовий токен — як отримати (для автора)

1. На комп'ютері відкрийте **api.monobank.ua**.
2. Авторизуйтеся: відскануйте QR-код у застосунку monobank і підтвердіть вхід.
3. Знайдіть кнопку створення **тестового токена** (на сторінці еквайрингу) і натисніть її.
4. Скопіюйте токен і **збережіть у менеджері паролів або в нотатці лише на своєму комп'ютері**. Нікому його не надсилайте, у чат теж.
5. Вставлятимемо його на етапі розгортання: локально — у `.dev.vars` (`MONO_TOKEN=...`), на сервері — командою `npx wrangler secret put MONO_TOKEN` (Wrangler сам попросить вставити значення).

## Джерела

- monobank: [створення рахунку й статуси](https://monobank.ua/api-docs/acquiring/methods/ia/post--api--merchant--invoice--create) · [тестування](https://monobank.ua/api-docs/acquiring/dev/test/docs--testing) · [перевірка підпису вебхука](https://monobank.ua/api-docs/acquiring/dev/webhooks/verify) · [публічний ключ](https://monobank.ua/api-docs/acquiring/dev/webhooks/get--api--merchant--pubkey) · [статус рахунку](https://monobank.ua/en/api-docs/acquiring/methods/qr/get--api--merchant--invoice--status)
- Telegram: [Payments](https://core.telegram.org/bots/payments)
