# 04 — Сценарії та тексти

Що тут: покрокові сценарії клієнта, адміна, майстра і демо-режиму з точними текстами українською та англійською, плюс граничні випадки. Функції посилаються на ID з `02-prd.md`, тон — `03-brand.md`.

## 0. Умовні позначення

- **MSG-…** — повідомлення бота в чаті. **S-…** — екран Mini App. **T-…** — тост/плашка. **D-…** — діалог підтвердження.
- `[Кнопка]` — inline-кнопка; `[Кнопка]↗` — відкриває Mini App (`web_app`); `[Кнопка]🔗` — зовнішнє посилання (`url`).
- `{змінна}` — підставляється кодом. Ключ i18n = ID у нижньому регістрі через крапку: `MSG-START.text` → `msg.start.text`.
- Тексти — як є. Змінювати можна лише разом із цим документом.

### Формати

| Що | UA | EN |
|---|---|---|
| Дата коротко `{date}` | пт, 19 груд | Fri, Dec 19 |
| Дата повно `{date_full}` | п'ятниця, 19 грудня | Friday, December 19 |
| Відносні дні | сьогодні, завтра | today, tomorrow |
| Час `{time}` | 14:30 | 2:30 PM |
| Проміжок `{time_range}` | 14:30–16:00 | 2:30–4:00 PM |
| Тривалість `{duration}` | 1 год 30 хв · 45 хв | 1 h 30 min · 45 min |
| Ціна `{price}` | 450 грн | 450 UAH |
| Рейтинг `{rating}` | ⭐ 4,9 (32) | ⭐ 4.9 (32) |

Форматування — через `Intl` з локаллю `uk-UA` / `en-US` і часовим поясом салону.

**Картка** — вигляд повідомлень бота про запис (рішення 110): жирний заголовок, під ним цитата Telegram (`<blockquote>`) з деталями, нижче звичайний рядок про гроші або питання. Далі в документі: «заголовок / цитата / низ».

| Рядок цитати | UA | EN |
|---|---|---|
| `{when}` (жирний) | вт, 22 грудня, 14:00–18:00 | Tue, December 22, 2:00–6:00 PM |
| послуги | {services} (у нагадуваннях {services_short}) | {services} |
| майстер | Майстер: {master} | Pro: {master} |
| адреса (лише клієнту, коли візит попереду) | {address} | {address} |

`{візит}` = ці рядки разом. Майстрові його ім'я не пишемо.

## 1. Точки входу

### Команди бота (BotFather / `setMyCommands`)

| Команда | UA | EN | Де |
|---|---|---|---|
| `/start` | Головне меню | Main menu | завжди |
| `/book` | Записатися | Book now | завжди |
| `/my` | Мої записи | My bookings | завжди |
| `/lang` | Мова | Language | завжди |
| `/help` | Допомога | Help | завжди |
| `/admin` | Адмінка (демо) | Admin panel (demo) | лише `MODE=demo` |

**Кнопка меню бота** (`setChatMenuButton`): «Записатися» / «Book» → Mini App, головний екран.

### Deep links (`?startapp=` для Mini App, `?start=` для бота)

| Параметр | Що відкриває |
|---|---|
| `book` | Mini App → S-SERVICES |
| `my` | Mini App → S-MY |
| `admin` | Mini App → адмінка (лише для адмінів; у демо — для всіх) |
| `rebook_{bookingId}` | S-TIME з послугами й майстром із запису |
| `resch_{bookingId}` | S-TIME у режимі перенесення |
| `bk_{bookingId}` | Картка запису (клієнта чи адміна — за роллю) |
| `inv_m_{token}` | Прив'язка майстра |
| `inv_a_{token}` | Додавання адміна |
| `from_{label}` | Головне меню; мітка сайту для F-D7 (латиниця, цифри, дефіс, до 24 символів) |

Бот на `?start=book` / `my` / `admin` відповідає так само, як на `/book` / `/my` / `/admin`. На `rebook_…`, `resch_…` (MSG-BOOK) і `bk_…` (MSG-MY) кнопка відкриває Mini App на маршруті `#/go/{payload}`. Невідомий параметр → MSG-START.

### Повідомлення команд (`/book`, `/my`, `/help`, `/admin`, контакт)

| ID | UA | EN | Кнопки |
|---|---|---|---|
| MSG-BOOK | Оберіть послугу та вільний час — це займе пів хвилини. | Pick a service and a free time — it takes half a minute. | `[📅 Записатися]↗` (S-HOME, як усі кнопки «Записатися» в боті) |
| MSG-MY | Ваші записи — у застосунку. Перенести чи скасувати можна в один тап. | Your bookings are in the app. Reschedule or cancel in one tap. | `[Мої записи]↗` |
| MSG-HELP | Я записую до **{salon_name}**.<br>/book — записатися<br>/my — мої записи<br>/lang — змінити мову<br>Питання до салону — у «Про салон». | I book appointments at **{salon_name}**.<br>/book — book now<br>/my — my bookings<br>/lang — change language<br>Questions for the salon — see "About". | `[📅 Записатися]↗` `[ℹ️ Про салон]` |
| MSG-ADMIN (demo) | Ваш демо-салон: розклад, послуги, статистика. Змінюйте сміливо — ці дані бачите лише ви. | Your demo salon: schedule, services, stats. Change anything — only you see this data. | `[⚙️ Увійти як адмін (демо)]↗` |
| MSG-CONTACT-OK | Дякуємо, телефон збережено. | Thanks, your phone number is saved. | — |

`/admin` у production немає в меню; якщо набрати вручну — E19. Контакт зберігається лише якщо `contact.user_id == from.id`; чужий контакт → E19.

## 2. Клієнт

### F-C1. Перший запуск (C-01)

1. Користувач натискає «Старт».
2. Бот надсилає **MSG-START** (перший раз) або **MSG-START-BACK** (повторно).
3. Користувач тисне `[📅 Записатися]↗` → Mini App. Якщо онбординг не пройдено — **S-ONB-1…3**, інакше **S-HOME**.

**MSG-START**

| | UA | EN |
|---|---|---|
| text | Привіт, {first_name}! Я бот запису **{salon_name}**. Оберіть послугу та вільний час — це займе пів хвилини. | Hi, {first_name}! I'm the booking bot for **{salon_name}**. Pick a service and a free time — it takes half a minute. |
| demo-рядок (лише demo) | _Це демо Slotiva: спробуйте записатися, а потім відкрийте адмінку свого салону._ | _This is a Slotiva demo: make a booking, then open your salon's admin panel._ |
| `[📅 Записатися]↗` | 📅 Записатися | 📅 Book now |
| `[Мої записи]↗` | Мої записи | My bookings |
| `[Про салон]` | ℹ️ Про салон | ℹ️ About |
| `[Адмінка]↗` (demo) | ⚙️ Увійти як адмін (демо) | ⚙️ Enter as admin (demo) |
| `[Хочу такого бота]` (demo) | 💬 Хочу такого бота | 💬 I want this bot |

**MSG-START-BACK**: перший рядок «З поверненням, {first_name}!» / «Welcome back, {first_name}!», далі — якщо є майбутній запис: «Ваш найближчий запис: {date} о {time}, {service_short}.» / «Your next booking: {date} at {time}, {service_short}.». Кнопки — як у MSG-START.

**MSG-ABOUT**

| | UA | EN |
|---|---|---|
| text | **{salon_name}**<br>{salon_description}<br>📍 {address}<br>🕐 {hours_summary} | same structure |
| `[Маршрут]🔗` | 📍 Маршрут | 📍 Directions |
| `[Instagram]🔗` (якщо задано) | Instagram | Instagram |
| `[Записатися]↗` | 📅 Записатися | 📅 Book now |

`{hours_summary}`: «Пн–Пт 9:00–20:00, Сб 10:00–18:00, Нд — вихідний» / «Mon–Fri 9 AM–8 PM, Sat 10 AM–6 PM, Sun closed».

**S-ONB-1…3** (кнопки: «Далі» / «Next», на третьому «Спробувати» / «Try it»; «Пропустити» / «Skip» угорі праворуч)

| Екран | UA заголовок / текст | EN title / text |
|---|---|---|
| 1 | Запис за 30 секунд / Послуга, майстер, вільний час — і готово. | Book in 30 seconds / Service, pro, free time — done. |
| 2 | Нагадаємо й збережемо час / Нагадування за добу й за 2 години, перенесення в один тап. | We'll remind you / Reminders a day and 2 hours before, reschedule in one tap. |
| 3 (demo) | Спробуйте і як власник / У меню є адмінка вашого демо-салону: розклад, послуги, статистика. | Try it as the owner too / The menu has your demo salon's admin: schedule, services, stats. |
| 3 (prod) | Оплата і відгуки / Передоплата онлайн, а після візиту — оцінка майстру. | Payments and reviews / Pay a deposit online and rate your pro after the visit. |

**S-HOME**

| Елемент | UA | EN |
|---|---|---|
| Шапка | обкладинка, {salon_name}, {salon_tagline}, `[📍 Маршрут]` | cover, {salon_name}, {salon_tagline}, `[📍 Directions]` |
| Картка найближчого запису | Ваш візит · {date}, {time} · {master} | Your visit · … |
| CTA | Записатися | Book now |
| CTA, клієнт уже був | Записатися на {day}, {time} | Book for {day}, {time} |
| Секція (новий клієнт) | Що робимо? | What can we do for you? |
| Плитка | Усі послуги · {n} послуг, {m} майстри | All services · {n} services, {m} pros |
| Продовжити (є чернетка, E8) | Продовжити запис · {services_short} | Continue booking · {services_short} |
| Повторити | Як минулого разу, {master} · {services_short} | Same as last time, {master} · {services_short} |
| Таб-бар | Головна · Мої записи · Профіль | Home · Bookings · Profile |
| Футер | Працює на Slotiva | Powered by Slotiva |

### F-C2. Запис (C-02…C-06)

Кроки: Послуги → Час → Підтвердження. Майстра обирають в аркуші на екрані часу (рішення 104). Назад — системна кнопка Telegram `BackButton`.

**S-SERVICES**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Що робимо? | What can we do for you? |
| Рядок послуги | {name} · {duration} · {price} | same |
| Бейдж | Передоплата | Deposit |
| Нижня панель | {services_short} · {duration} · {price} | same |
| CTA | Далі · {n} {послуга/послуги/послуг} | Next · {n} service(s) |
| T-LIMIT3 | Можна обрати до 3 послуг за візит | You can pick up to 3 services per visit |

**S-MASTER** — шторка на S-TIME (рішення 104)

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Оберіть майстра | Choose a pro |
| Перша картка | Будь-який вільний · Покажемо найбільше вільного часу | Any available · We'll show the most free time |
| Картка | {name} · {role} · {rating} | same |
| Порожньо | Немає майстра, який виконує всі обрані послуги разом. Приберіть одну з послуг. | No single pro does all the selected services. Remove one of them. |
| Порожньо CTA | Змінити послуги | Change services |

**S-TIME**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Коли вам зручно? | When suits you? |
| Поради | Найраніше · Після обіду · У вихідний (якщо у вихідні не працюють — На тому тижні) | Earliest · Afternoon · Weekend (or Next week) |
| Дні | Або інший день · Що вищий стовпчик, то більше часу | Or another day · Taller bar, more free time |
| Увесь місяць, підказка | Що довша риска, то більше вільного часу. Бліді дні недоступні. | Longer line, more free time. Pale days are unavailable. |
| Групи | Ранок · День · Вечір (до 12:00 / 12:00–17:00 / після 17:00) | Morning · Afternoon · Evening |
| Плашка часового поясу | Час указано за {city}. У вас зараз {local_time}. | Times are in {city} time. It's {local_time} where you are. |
| День без слотів | На цей день вільного часу немає. Найближчий — {date}. | No free time on this day. Nearest: {date}. |
| Кнопка | Показати {date} | Show {date} |
| Усе зайнято | Найближчим часом усе зайнято. Напишіть салону — спробуємо знайти час. | Fully booked for now. Message the salon and we'll try to find a time. |
| Підсумок над кнопкою | {services_short} · до {time} · {price} | {services_short} · until {time} · {price} |
| CTA після вибору слоту | Далі · {day}, {time} | Next · {day}, {time} |

**S-PLANS** (замість S-TIME, коли послуги роблять різні майстри; рішення 113)

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Оберіть, як зручніше | Choose what suits you |
| Плашка | Послуги зроблять двоє (троє) майстрів / Ми підібрали готові варіанти | Two (Three) pros will do these services / We've put together a few options |
| Назви варіантів | Усе за один день · У вихідний · Після обіду · Зранку · У різні дні, зате раніше · Іншого дня | All in one day · At the weekend · In the afternoon · In the morning · Different days, but sooner · Another day |
| Очікування (від 15 хв) | Між майстрами зачекати {duration} | {duration} of waiting between pros |
| Вручну | Обрати самостійно / Час до кожного майстра окремо | Choose your own times / A separate time for each pro |
| Варіантів немає | Майстри найближчим часом дуже зайняті. Оберіть час до кожного окремо. | The pros are very busy these days. Pick a time for each one. |
| Підсумок, CTA | {n} послуги · до {time} · {price}; Далі · {day}, {time} | same |

**S-PARTS** (час до кожного майстра; рядок відкриває S-TIME для його послуг)

| Елемент | UA | EN |
|---|---|---|
| Заголовок / підзаголовок | Час до кожного майстра / Можна в різні дні | A time for each pro / Different days are fine |
| Рядок | {master} · {service} · {date}, {time_range} або «Обрати час» | same |
| Підсумок | Лишилося обрати: {n} / Усе обрано | Left to choose: {n} / All set |

**S-CONTACT** (лише якщо телефону ще немає; рішення 108). Два вигляди: номер із Telegram (`WebApp.requestContact()`) або вписаний вручну. Другий відкривається кнопкою, після відмови або якщо номер не прийшов за 8 с

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Лишився ваш номер | Just your number left |
| Текст (Telegram) | Натисніть кнопку внизу, і Telegram передасть його сам. Вписувати не треба. | Tap the button below and Telegram will share it. No typing needed. |
| Текст (вручну) | Впишіть номер, за яким вам можна зателефонувати. | Enter a number we can call you on. |
| Ім'я | Ім'я · {name} `[олівець]` | Name · {name} `[pencil]` |
| Телефон (Telegram) | Візьмемо з вашого Telegram | From your Telegram |
| Перемикач | Вписати інший номер / Взяти з Telegram | Enter another number / Use my Telegram number |
| Помилка | Перевірте номер телефону. | Check the phone number. |
| Примітка | Номер побачить лише салон, щоб попередити вас, якщо щось зміниться. Реклами не надсилаємо. | Only the salon sees it, to reach you if anything changes. No ads, ever. |
| CTA | Поділитися номером / Далі | Share my number / Next |

**S-CONFIRM**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Перевірте запис | Check your booking |
| Картка часу | {day}, {date} · {time_range} `[олівець]` | same |
| Рядки | Послуга `[олівець]` · Майстер · Де | Service `[pencil]` · Pro · Where |
| Вартість (без передоплати) | Вартість · оплата на місці · {price} | Total · pay at the salon · {price} |
| Вартість (з передоплатою) | Зараз {prepay} · На місці {rest} · Вартість {price} | Now {prepay} · At the salon {rest} · Total {price} |
| Правило | Безкоштовне скасування й перенесення — до {deadline_date} {deadline_time}. | Free cancellation and rescheduling until {deadline_date} {deadline_time}. |
| Правило (дедлайн уже минув) | До візиту менше {N} год, тому перенести його чи скасувати безкоштовно вже не вийде. | Your visit is less than {N} h away, so free cancellation and rescheduling are no longer possible. |
| CTA (без оплати) | Записатися на {time} | Book for {time} |
| CTA (з оплатою) | Оплатити {prepay} і записатися | Pay {prepay} and book |
| CTA (повна оплата) | Оплатити {price} і записатися | Pay {price} and book |

**S-CONFIRM для кількох майстрів:** картка часу — {date}, {time_range} всього візиту й «{n} майстри за один прихід» / «{n} pros in one visit» (або дати й «у різні дні» / «on different days»); рядки майстрів із часом, послугою, ціною і `[Змінити]`; одна вартість. CTA без оплати — «Записатися на обидві» / «на всі три» («Book both» / «Book all three»). Час зайняли → «Один із часів щойно зайняли. Ось нові варіанти.» / «One of the times was just taken. Here are new options.» і знову S-PLANS.

**Після натискання CTA (без оплати):** запис `confirmed` → **S-SUCCESS** + **MSG-BOOKED** + сповіщення адміну/майстру.

**S-SUCCESS**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Готово, чекаємо вас | You're booked, see you soon |
| Картка | {day}, {date} · {time_range} · {services} · {master} · {address}; кілька майстрів — рядок на кожного | same |
| Нагадування | Нагадаємо за добу й за 2 години (до візиту менше доби — Нагадаємо за 2 години) | We'll remind you a day and 2 hours before (or 2 hours before) |
| Кнопки | В календар · Маршрут · Мої записи · На головну | Add to calendar · Directions · My bookings · Home |

**MSG-BOOKED**

| | UA | EN |
|---|---|---|
| фото | обкладинка салону (`cover.jpg` ніші); не завантажилась — те саме без фото | — |
| заголовок | ✅ Ви записані в {salon_short} | ✅ You're booked at {salon_short} |
| цитата | {візит} з адресою | — |
| низ | {payment_line} | {payment_line} |
| `{payment_line}` | На місці **{price}** / Сплачено **{prepay}**, на місці **{rest}** / Оплачено повністю | Pay at the salon: **{price}** / Paid **{prepay}**, at the salon **{rest}** / Fully paid |
| `[Мої записи]↗` | Мої записи | My bookings |
| `[Маршрут]🔗` | 📍 Маршрут | 📍 Directions |
| `[Додати в календар]🔗` | 🗓 Додати в календар | 🗓 Add to calendar |

### F-C3. Оплата (C-07)

1. На S-CONFIRM клієнт тисне «Оплатити…». Сервер атомарно створює запис `pending_payment` (слот утримується 15 хв) і рахунок у mono.
2. Mini App відкриває сторінку оплати (`openLink`) і показує **S-PAY-WAIT**.
3. Підписаний вебхук mono → запис `confirmed` → S-SUCCESS + MSG-BOOKED. Якщо вебхук не прийшов — Mini App кожні 3 с питає статус, сервер звіряє з mono (деталі — `07-payments.md`).

**S-PAY-WAIT**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Чекаємо підтвердження оплати… | Waiting for payment confirmation… |
| Таймер | Час за вами ще {mm:ss} | Your slot is held for {mm:ss} |
| Текст | Щойно банк підтвердить {prepay}, запис з'явиться тут сам. | Once the bank confirms {prepay}, your booking appears here. |
| Кнопки | Повернутися до оплати · Скасувати | Back to payment · Cancel |
| Демо-плашка | Демо: гроші не списуються. Тестова картка: {test_card} | Demo: no real money is charged. Test card: {test_card} |

Після повернення з банку — сторінка: «Перевіряємо оплату» / «Checking your payment» · «Поверніться в Telegram — там уже видно, чи все готово.» / «Go back to Telegram — it already shows whether everything is ready.» · `[Відкрити Telegram]` / `[Open Telegram]`. Призначення платежу в банку: «Передоплата: …» / «Deposit: …», «Оплата: …» / «Payment: …».

Рахунок не створився (mono недоступний): тост «Оплата тимчасово недоступна. Спробуйте за кілька хвилин.» / «Payment is temporarily unavailable. Please try again in a few minutes.»

**MSG-PAY-FAIL** (і той самий текст на S-PAY-WAIT)

| | UA | EN |
|---|---|---|
| заголовок | Оплата не пройшла | The payment didn't go through |
| цитата | {візит} | — |
| низ | Гроші не списано. Спробуйте ще раз або іншу картку. Час за вами ще {mm} хв. | You weren't charged. Try again or use another card. Your slot is held for {mm} more min. |
| `[Спробувати ще раз]` | 💳 Спробувати ще раз | 💳 Try again |
| `[Оплачу на місці]` (якщо дозволено) | Оплачу на місці | I'll pay at the salon |

**MSG-PAY-EXPIRED**

| | UA | EN |
|---|---|---|
| заголовок | Звільнили ваш час | Your slot was released |
| цитата | {візит} | — |
| низ | Ми не дочекалися оплати. Запишіться знову — це швидко. | We didn't receive the payment. Book again — it's quick. |
| `[Записатися знову]↗` | Записатися знову | Book again |

### F-C4. Нагадування (C-08)

**MSG-R24** (за 24 год; не надсилається, якщо запис створено пізніше ніж за 24 год до візиту)

| | UA | EN |
|---|---|---|
| заголовок | ⏰ Завтра о {time} чекаємо вас у {salon_short} | ⏰ See you tomorrow at {time} at {salon_short} |
| ↳ демо, «Надіслати нагадування зараз», візит сьогодні | ⏰ Сьогодні о {time} чекаємо вас у {salon_short} | ⏰ See you today at {time} at {salon_short} |
| ↳ демо, візит пізніше, ніж завтра | ⏰ {date} о {time} чекаємо вас у {salon_short} | ⏰ See you on {date} at {time} at {salon_short} |
| цитата | {візит} з адресою | — |
| низ | Усе в силі? | Still on? |
| `[Підтверджую]` | ✅ Підтверджую | ✅ I'll be there |
| `[Перенести]↗` | Перенести | Reschedule |
| `[Скасувати]` | Скасувати | Cancel |

**MSG-R2** (за 2 год)

| | UA | EN |
|---|---|---|
| заголовок | ⏰ Через 2 години чекаємо вас у {salon_short} | ⏰ See you at {salon_short} in 2 hours |
| цитата | {візит} з адресою | — |
| Кнопки | `[📍 Маршрут]🔗` `[Перенести]↗` `[Скасувати]` | `[📍 Directions]` `[Reschedule]` `[Cancel]` |

Якщо до візиту < дедлайну — кнопка `[Перенести]` не показується, а `[Скасувати]` веде на D-CANCEL-LATE.

**Відповіді на кнопки:**

| Дія | Результат | UA | EN |
|---|---|---|---|
| Підтверджую | Позначка `client_confirmed`, кнопки зникають; текст спливає і дописується під нагадуванням з «✅» | Дякуємо, чекаємо! | Thanks, see you soon! |
| Скасувати | Повідомлення замінюється на D-CANCEL або D-CANCEL-LATE (inline) | (див. F-C5) | |
| ↳ Залишити | Замість питання — нагадування про запис, кнопка `[Мої записи]↗` | Ваш найближчий запис: {date} о {time}, {service_short}. | Your next booking: {date} at {time}, {service_short}. |

### F-C5. Мої записи, перенесення, скасування (C-09)

**S-MY**

| Елемент | UA | EN |
|---|---|---|
| Таби | Майбутні · Минулі | Upcoming · Past |
| Картка | {date}, {time_range} · {services_short} · {master} · статус | same |
| Візит до кількох майстрів | Одна картка: {date}, {time_range} або «Візит на {n} дні», рядок на кожного майстра | «Visit over {n} days» |
| Статуси | Підтверджено · Очікує оплати · Очікує підтвердження · Скасовано · Відбувся · Неявка | Confirmed · Awaiting payment · Awaiting approval · Cancelled · Completed · No-show |
| Кнопки (майбутні) | Маршрут · Перенести · Скасувати запис | Directions · Reschedule · Cancel booking |
| Кнопки (минулі) | Обрати час · Оцінити (якщо ще не оцінено) | Pick a time · Rate |
| Останній візит | Повторити · {service} `[Обрати час]` | Repeat · {service} `[Pick a time]` |
| Порожньо (майбутні) | Записів поки немає. Оберіть зручний час — це пів хвилини. | No bookings yet. Pick a time — it takes half a minute. |
| Порожньо CTA | Записатися | Book now |
| Порожньо (минулі) | Тут з'являться ваші візити. | Your past visits will appear here. |

**Перенесення:** S-TIME із заголовком «Перенесення запису» / «Reschedule» і тими самими послугами та майстром (можна змінити майстра) → **D-RESCH**:

| | UA | EN |
|---|---|---|
| текст | Перенести з {old_date} {old_time} на {new_date} {new_time}? | Move from {old_date} {old_time} to {new_date} {new_time}? |
| CTA | Перенести на {new_time} | Move to {new_time} |
| Відміна | Залишити як було | Keep as is |

Після — **MSG-RESCHEDULED**: заголовок «🔄 Перенесли ваш запис» / «🔄 Your booking was moved», цитата {візит} з адресою. Прапорці нагадувань скидаються. Передоплата переходить на новий запис.

**Візит до кількох майстрів.** «Перенести» і «Скасувати запис» спершу питають: «Що перенести?» / «What to move?», «Що скасувати?» / «What to cancel?» — «Увесь візит» / «The whole visit» або один майстер. Весь візит: S-PLANS → «Перенести весь візит?» / «Move the whole visit?» → «Перенесли ваш візит: {when}.» / «Your visit was moved: {when}.»; «Скасувати весь візит: {when}?» / «Cancel the whole visit: {when}?». Неоплачений скасовується лише цілим. Скасування однієї оплаченої послуги пояснює суму: «Передоплата була за весь візит. Частку цієї послуги, {prepay}, повернемо на картку; {rest} лишаються за інші послуги.»

**D-CANCEL** (до дедлайну)

| | UA | EN |
|---|---|---|
| текст | Скасувати запис на {date} о {time}? | Cancel your booking on {date} at {time}? |
| рядок про гроші (якщо є передоплата) | Передоплату {prepay} повернемо на картку. | We'll refund your {prepay} deposit to your card. |
| Перша кнопка (лише Mini App) | Перенести на інший час | Move to another time |
| CTA (червона) | Скасувати запис | Cancel booking |
| Відміна | Залишити | Keep it |

**D-CANCEL-LATE** (після дедлайну)

| | UA | EN |
|---|---|---|
| текст | До візиту менше {N} год, тому передоплата {prepay} не повертається. Скасувати запис? | Your visit is less than {N} h away, so the {prepay} deposit is non-refundable. Cancel anyway? |
| без передоплати | До візиту менше {N} год. Скасувати запис? Будь ласка, наступного разу скасовуйте раніше. | Your visit is less than {N} h away. Cancel anyway? Please cancel earlier next time. |
| CTA / Відміна | Скасувати запис / Залишити | Cancel booking / Keep it |

**MSG-CANCELLED**

Заголовок «Скасували запис» / «Booking cancelled», цитата {візит}, низ:

| Випадок | UA | EN |
|---|---|---|
| з поверненням | Передоплату **{prepay}** повернемо на картку протягом кількох хвилин. | Your **{prepay}** deposit will be refunded within minutes. |
| скасовано одну послугу оплаченого візиту | Передоплата була за весь візит. Частку цієї послуги, **{prepay}**, повернемо на картку протягом кількох хвилин; **{rest}** лишаються за інші послуги. | The deposit was for the whole visit. This service's share, **{prepay}**, will be refunded within minutes; **{rest}** stays for the other services. |
| без передоплати / пізно | Будемо раді бачити вас іншим разом. | Hope to see you another time. |
| кнопка | `[Записатися знову]↗` Записатися знову | Book again |

### F-C6. Відгук і повторний запис (C-10, C-11)

1. Через 2 год після кінця `completed`-запису — **MSG-REVIEW**.
2. Оцінка → **MSG-REVIEW-THANKS** (4–5) або **MSG-REVIEW-SORRY** (1–3) і очікування коментаря 24 год (наступне текстове повідомлення клієнта = коментар).

**MSG-REVIEW**: «Як вам візит до {master}? Оцініть від 1 до 5 — це допоможе нам ставати кращими.» / «How was your visit with {master}? Rate it from 1 to 5 — it helps us improve.» Кнопки в один ряд: `[1]` `[2]` `[3]` `[4]` `[5]` (текст кнопки: «⭐ {n}», тобто «⭐ 5» тощо).

| ID | UA | EN | Кнопки |
|---|---|---|---|
| MSG-REVIEW-THANKS | Дякуємо! Якщо хочете, напишіть у відповідь пару слів для майстра. | Thank you! Feel free to reply with a few words for your pro. | `[Записатися знову]↗` · `[Пропустити]` |
| MSG-REVIEW-SORRY | Шкода, що візит не був ідеальним. Розкажіть у відповідь, що сталося, — адміністратор прочитає особисто. | Sorry your visit wasn't perfect. Reply and tell us what happened — the admin will read it personally. | `[Пропустити]` |
| MSG-REVIEW-COMMENT-OK | Дякуємо, передали! | Thanks, we've passed it on! | `[Записатися знову]↗` |
| MSG-REVIEW-SKIP | Добре! Дякуємо за оцінку. | Got it! Thanks for rating. | — |

### F-C7. Мова (C-12)

`/lang` → **MSG-LANG**: «Оберіть мову / Choose language» `[🇺🇦 Українська]` `[🇬🇧 English]` → «Готово, тепер українською.» / «Done, switched to English.». У Mini App — Профіль → Мова, перемикання без перезапуску.

### F-C8. Обмеження (C-13)

| ID | Коли | UA | EN |
|---|---|---|---|
| T-LIMIT-ACTIVE | ліміт майбутніх записів | one: У вас уже {n} майбутній запис. Щоб додати новий, скасуйте його або дочекайтеся візиту. · few: У вас уже {n} майбутні записи. Щоб додати новий, скасуйте один або дочекайтеся візиту. · many: У вас уже {n} майбутніх записів. Щоб додати новий, скасуйте один або дочекайтеся візиту. | one: You already have {n} upcoming booking. Cancel it or wait until the visit has passed. · other: You already have {n} upcoming bookings. Cancel one or wait until a visit has passed. |
| S-BLOCKED | клієнт заблокований (на S-SERVICES замість списку) | На жаль, онлайн-запис для вас недоступний. Зв'яжіться із салоном — ми все вирішимо. | Online booking isn't available for you. Please contact the salon and we'll sort it out. |
| T-PREPAY-REQUIRED | лічильник ≥ порогу (на S-CONFIRM, опція «на місці» прихована) | Для вашого запису потрібна передоплата. Вона зараховується у вартість послуги. | A deposit is required for your booking. It counts toward the service price. |

## 3. Адміністратор

### F-A1. Вхід (A-01)

- Prod: deep link `admin` або `[Адмінка]` у профілі, видно лише адмінам. Сторонній користувач, що відкрив `admin`, бачить головну клієнта без помилки.
- Demo: `[⚙️ Увійти як адмін (демо)]` → **S-ADM-HOME**; угорі перемикач ролей (F-D2).

**S-ADM-HOME** (таб-бар адміна: Розклад · Клієнти · Статистика · Ще)

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Сьогодні · {date} | Today · {date} |
| Увага | {n} записи чекають на вас · Підтвердити запис, чекаємо оплату | {n} bookings need you · Approve a booking, awaiting payment |
| Аркуш «Чекають на вас» | Підтвердіть запис · Чекаємо оплату · Робити нічого не треба. Якщо оплати не буде, час звільниться сам. | Approve booking · Awaiting payment · Nothing to do. If it isn't paid, the time frees up by itself. |
| Блоки | Зараз · Далі · Вільно (натисніть, щоб записати) | Now · Next · Free (tap to book) |
| Перехід | Увесь день, ще {n} візитів | Full day, {n} more visits |
| Таби | Розклад · Клієнти · Статистика · Ще | Schedule · Clients · Stats · More |
| «Ще», групи | Робота (Послуги · Майстри · Закрити час) · Команда (Запросити майстра · Запросити адміна) · Салон (Налаштування · Google Sheets) · Застосунок клієнта · Скинути демо (demo) | Work · Team · Salon · Client app · Reset demo |

### F-A2. Розклад (A-02)

**Картка запису, візит до кількох майстрів:** замість рядків запису — «Візит до {n} майстрів» / «Visit to {n} pros» і карусель: слайд на майстра (фото, ім'я, день, час, послуга, оплата), сусідній видно збоку, під нею крапки. Кнопки внизу діють на запис, що на екрані; скасування — «Лише цю послугу» / «Only this service» або «Увесь візит» / «The whole visit».

**S-ADM-SCHEDULE**: «Увесь день» / «Full day», перемикач «Список · Сітка · Тиждень»; стрілки, свайп і календар за натисканням на дату; кнопка «Сьогодні» / «Today»; «Назад» веде на S-ADM-HOME. Сітка: колонки майстрів, шкала 15 хв, записи кольором статусу, перерви й закритий час заштриховані. Тап по запису → **S-ADM-BOOKING**.

**S-ADM-BOOKING**

| Елемент | UA | EN |
|---|---|---|
| Шапка | {client} · {phone} `[Подзвонити]` `[Написати]` | … `[Call]` `[Message]` |
| Рядки | Час великим · Послуги · Майстер · Оплата ({total} на місці / {total}, з них {prepay} наперед / {total} онлайн) · Джерело (Telegram / телефоном) | Time in large type · Services · Pro · Payment ({total} at the salon / {total}, {prepay} of it upfront / {total} online) · Source (Telegram / phone) |
| Картка клієнта (перехід) | {visits} візитів · {no_shows} неявок · {late_cancels} пізніх скасувань | {visits} visits · {no_shows} no-shows · {late_cancels} late cancellations |
| Дії (майбутній) | Перенести · Скасувати запис | Reschedule · Cancel booking |
| Дії (почався/минув) | Прийшов · Не прийшов | Arrived · No-show |
| D-ADM-CANCEL | Скасувати запис на {date} {time}? {client} отримає повідомлення{, передоплату буде повернено}. · `[Скасувати запис]` `[Залишити]` | Cancel {client}'s booking on {date} {time}? The client will be notified{ and the deposit refunded}. |
| T-NOSHOW | Позначили неявку. У клієнта {n} неявок. | Marked as no-show. Client has {n} no-shows. |

Клієнт при скасуванні адміном отримує **MSG-CANCELLED-BY-SALON**: заголовок «На жаль, салон скасував ваш запис» / «Unfortunately, the salon cancelled your booking», цитата {візит}, низ «Передоплату **{prepay}** повернемо.» (якщо була) і «Оберіть інший час — будемо раді вас бачити.» / «Your **{prepay}** deposit will be refunded.», «Pick another time — we'd love to see you.» `[Обрати інший час]↗`.

**Підписи екранів адміна** (додано в етапі 6, рішення 57)

| Елемент | UA | EN |
|---|---|---|
| Вигляди | Список · Сітка · Тиждень | List · Grid · Week |
| Минулі візити в списку | Сьогодні вже було {n} візити | {n} visits earlier today |
| Картка запису, під «Прийшов / Не прийшов» | Можна не позначати: за годину після кінця візит сам стане «Відбувся». | No need to mark it: an hour after the end it becomes Completed. |
| D-ADM-CANCEL, клієнт без Telegram | Скасувати запис на {date} {time}? {client} не отримає повідомлення, бо запис зроблено телефоном. Попередьте дзвінком. | Cancel {client}'s booking on {date} {time}? This client booked by phone and won't get a message — please call them. |
| S-ADM-NEW, кнопка, поки не все вибрано (веде до потрібного місця) | Оберіть або додайте клієнта · Введіть ім'я клієнта · Введіть телефон клієнта · Оберіть послугу · Оберіть майстра · Оберіть час | Choose or add a client · Enter the client's name · Enter the client's phone · Choose a service · Choose a pro · Choose a time |
| Немає візитів до кінця дня | На сьогодні візитів більше немає. | No more visits today. |
| Порожній день | На цей день записів немає. | No bookings on this day. |
| Перетин без деталей | Цей час щойно зайняли. Оберіть інший. | This time was just taken. Choose another. |
| Немає часу на день | На цей день часу немає. Оберіть інший. | No time on this day. Choose another. |
| Телефон не розпізнано | Перевірте номер телефону. | Check the phone number. |
| Закритий час | Час закрито `[Відкрити час]` → T «Час відкрито» | Time blocked `[Unblock time]` → "Time unblocked" |
| «Ще», частина А | Закрити час · Запросити майстра · Запросити адміна · Застосунок клієнта | Block time · Invite a pro · Invite an admin · Client app |
| Запрошення адміна | Надішліть це посилання новому адміністратору. Посилання одноразове, діє 7 днів. | Send this link to the new admin. The link works once and is valid for 7 days. |

### F-A3. Ручний запис (A-03)

Тап по вільній клітинці розкладу (майстер і час підставлені) або `[+]` → **S-ADM-NEW**:

| Поле / елемент | UA | EN |
|---|---|---|
| Клієнт | Пошук за ім'ям або телефоном · `[+ Новий клієнт]` | Search by name or phone · `[+ New client]` |
| Новий клієнт | Ім'я · Телефон | Name · Phone |
| Послуги / Майстер / Дата й час | як у клієнта, але адміну видно й зайнятий час (сірим) | |
| CTA | Створити запис на {time} | Create booking for {time} |
| Помилка перетину | Цей час перетинається з іншим записом: {client}, {time_range}. Оберіть інший. | This overlaps with {client}'s booking ({time_range}). Choose another time. |
| Помилка поза графіком | {master} у цей час не працює. | {master} isn't working at this time. |
| T-CREATED | Запис створено | Booking created |

**Послуги роблять різні майстри** (рішення 124): замість майстра й часу — «Оберіть, як зручніше» з картками S-PLANS і `[Обрати самостійно]`. Вручну: «Час до кожного майстра», для кожної частини — майстер і час.

| Елемент | UA | EN |
|---|---|---|
| Назад до карток | Готові варіанти | Ready options |
| Тап по часу, коли клієнт в іншого майстра | У цей час клієнт в іншого майстра. | The client is with another pro at this time. |

Перевищення лімітів клієнта (C-13) адміну дозволено. Клієнт із Telegram отримує MSG-BOOKED; без Telegram — нічого, запис позначено «телефоном».

### F-A4. Закрити час (A-04)

Довге натискання на вільний проміжок або «Ще → Графіки → Закрити час»: майстер, дата, з–до, причина (необов'язково). CTA «Закрити час» / «Block time». Якщо в проміжку є записи — «У цей час є {n} записів. Спочатку перенесіть або скасуйте їх.» / «There are {n} bookings in this period. Move or cancel them first.».

### F-A5. Послуги (A-05)

**S-ADM-SERVICES**: список за категоріями, `[+ Послуга]` / `[+ Service]`, перетягування для порядку. Форма: Категорія · Назва (UA) · Назва (EN) · Ціна · Тривалість (крок 15 хв) · Оплата: «Як у салоні / На місці / Передоплата / Повна» · Іконка · Видима для клієнтів (перемикач). CTA «Зберегти» / «Save». Приховати послугу з майбутніми записами можна — записи лишаються: «Послугу приховано. {n} майбутніх записів залишаються в силі.».

### F-A6. Майстри (A-06)

Форма: Фото · Ім'я · Посада · Послуги (мультивибір) · Порядок · Видимий. `[Запросити майстра]` → **MSG/T-INVITE**: «Надішліть майстру це посилання. Після переходу він бачитиме свій розклад.» `{link}` `[Скопіювати]` / «Send this link to the pro. Once opened, they'll see their schedule.». Посилання одноразове, діє 7 днів.

Майстер переходить за `inv_m_{token}` → бот: «Вітаємо, {master}! Тепер ви бачите свій розклад у {salon_name} і отримуватимете сповіщення про записи.» / «Welcome, {master}! You can now see your schedule at {salon_name} and will get booking notifications.» `[Мій розклад]↗` / `[My schedule]↗`. Прострочене/використане посилання: «Посилання вже недійсне. Попросіть адміністратора надіслати нове.» / «This link is no longer valid. Ask the admin for a new one.».

Адмін переходить за `inv_a_{token}` (запрошення з «Налаштування → Адміни») → бот: «Вітаємо! Тепер ви адміністратор {salon_name}: розклад, записи й сповіщення про них.» / «Welcome! You're now an admin at {salon_name}: schedule, bookings and their notifications.» `[Адмінка]↗` / `[Admin]↗`.

**Фото майстра й обкладинка (справжній салон, рішення 134, 135).** У «Налаштування → Салон» підказка: «Щоб змінити обкладинку, надішліть фото боту в чат.» / «To change the cover, send a photo to the bot in the chat.». У картці майстра підказка: «Щоб додати або замінити фото, надішліть його боту в чат.» / «To add or change the photo, send it to the bot in the chat.». Адмін надсилає боту фото → **MSG-MASTER-PHOTO** відповіддю на нього: «Фото отримано. Куди його поставити?» / «Got the photo. Where should it go?», кнопки — `[Обкладинка салону]` / `[Salon cover]`, імена майстрів і `[Скасувати]` / `[Cancel]` (→ «Добре, фото не збережено.» / «Okay, the photo was not saved.»).
- Обрано майстра: «Фото збережено. Майстер: **{master}**» / «Photo saved. Pro: **{master}**» `[Прибрати фото]` / `[Remove photo]` (→ «Фото прибрано. Майстер: **{master}**» / «Photo removed. Pro: **{master}**»).
- Обрано обкладинку: «Обкладинку збережено.» / «Cover saved.» `[Прибрати фото]` / `[Remove photo]` (→ «Обкладинку прибрано. Клієнти знову бачать типове фото.» / «Cover removed. Clients see the stock photo again.»).
- Фото вже видалено з чату, майстра немає або людина вже не адмін: «Не вдалося зберегти. Надішліть фото ще раз.» / «Couldn't save it. Please send the photo again.».
- Клієнт, майстер і демо: фото — як незрозумілий текст (E19).

### F-A7. Графіки (A-07)

**S-ADM-HOURS** для майстра: дні тижня з годинами (або «Вихідний» / «Day off»), перерви (`[+ Перерва]`), винятки за датами (`[+ Вихідний або відпустка]`). Зміна графіка, що зачіпає майбутні записи, блокується з поясненням: «Зміна зачіпає {n} записів. Перенесіть їх або скористайтеся сценарієм “Майстер не може працювати”.» з кнопкою переходу в F-A8.

### F-A8. Майстер захворів (A-07)

1. Картка майстра → `[Майстер не може працювати]` / `[Pro unavailable]`.
2. Період: дата з–по (за замовчуванням сьогодні–сьогодні). Причина: «Хвороба / Особисті обставини / Інше» — не показується клієнтам.
3. **S-ADM-AFFECTED**: «Зачеплено записів: {n}» і список. Для кожного — вибір:
   - «Передати {other_master}» (показуються лише вільні в цей час і з потрібними послугами);
   - «Скасувати з вибаченням».
   Кнопки масової дії: «Усім — передати, де можливо» · «Усім — скасувати».
4. CTA «Застосувати й повідомити клієнтів» / «Apply and notify clients».
5. Клієнтам:
   - передано: **MSG-MASTER-CHANGED** — заголовок «Невелика зміна: вас прийме {new_master}» / «A small change: {new_master} will see you», цитата {візит} з адресою, низ «{old_master} не зможе прийняти вас. Усе інше без змін.» / «{old_master} can't make it. Everything else stays the same.» `[Підходить]` `[Обрати інший час]↗` `[Скасувати]` (скасування без втрати передоплати незалежно від дедлайну);
   - скасовано: **MSG-MASTER-SICK** — заголовок «На жаль, {master} не зможе прийняти вас» / «Unfortunately, {master} can't see you», цитата {візит} без майстра, низ: речення про передоплату (як у MSG-CANCELLED-BY-SALON, лише якщо вона була) і «Оберіть інший час або іншого майстра:» / «Choose another time or pro:» (причину клієнтам не називаємо, рішення 58) + `[Обрати інший час]↗`; передоплата повертається автоматично. Неоплачений або непідтверджений візит до кількох майстрів знімається цілком: у цитаті весь візит з іменами майстрів (рішення 122).
   - «Підходить» / «Works for me» → «Дякуємо, чекаємо!» / «Thanks, see you soon!» (спливає і дописується під повідомленням з «✅»); «Скасувати» / «Cancel» → у тому ж повідомленні «Скасувати запис на {date} о {time}?» з `[Скасувати запис]` `[Залишити]`. Якщо запис тим часом змінився: «Запис уже змінено. Подивіться його в «Моїх записах».» / «This booking has already changed. See it in "My bookings".»
6. Період стає винятком у графіку, слоти майстра зникають.

**Підписи екранів F-A5…F-A8 і F-A12** (ключі `webapp/src/texts`):

| Ключ | UA | EN |
|---|---|---|
| `adm.tab.clients` | Клієнти | Clients |
| `adm.svc.title` | Послуги | Services |
| `adm.svc.add` | Послуга | Service |
| `adm.svc.new` | Нова послуга | New service |
| `adm.svc.category` | Категорія | Category |
| `adm.svc.name_uk` | Назва (UA) | Name (UA) |
| `adm.svc.name_en` | Назва (EN) | Name (EN) |
| `adm.svc.name_en.hint` | Якщо порожньо, показуємо українську назву. | If empty, the Ukrainian name is shown. |
| `adm.svc.price` | Ціна, грн | Price, UAH |
| `adm.svc.price.bad` | Введіть ціну числом, наприклад 450. | Enter the price as a number, e.g. 450. |
| `adm.svc.duration` | Тривалість | Duration |
| `adm.svc.payment` | Оплата | Payment |
| `adm.pay.inherit` | Як у салоні | Salon default |
| `adm.pay.onsite` | На місці | At the salon |
| `adm.pay.deposit` | Передоплата | Deposit |
| `adm.pay.full` | Повна | Full |
| `adm.svc.icon` | Іконка | Icon |
| `adm.svc.visible` | Видима для клієнтів | Visible to clients |
| `adm.hidden` | Прихована | Hidden |
| `adm.save` | Зберегти | Save |
| `adm.delete` | Видалити | Delete |
| `adm.drag` | Перетягніть, щоб змінити порядок | Drag to change the order |
| `adm.less` | Менше | Less |
| `adm.more_min` | Більше | More |
| `adm.upcoming.one` | {n} майбутній запис залишиться. Перенесіть його, якщо потрібно. | {n} upcoming booking will stay. Move it if needed. |
| `adm.upcoming.few` | {n} майбутні записи залишаться. Перенесіть їх, якщо потрібно. | {n} upcoming bookings will stay. Move them if needed. |
| `adm.upcoming.many` | {n} майбутніх записів залишаться. Перенесіть їх, якщо потрібно. | {n} upcoming bookings will stay. Move them if needed. |
| `t.svc.hidden` | Послугу приховано. | Service hidden. |
| `t.svc.hidden_n.one` | Послугу приховано. {n} майбутній запис залишається в силі. | Service hidden. {n} upcoming booking stays valid. |
| `t.svc.hidden_n.few` | Послугу приховано. {n} майбутні записи залишаються в силі. | Service hidden. {n} upcoming bookings stay valid. |
| `t.svc.hidden_n.many` | Послугу приховано. {n} майбутніх записів залишаються в силі. | Service hidden. {n} upcoming bookings stay valid. |
| `t.adm.deleted` | Видалено | Deleted |
| `d.delete` | Видалити «{name}»? Минулі записи залишаться в історії. | Delete "{name}"? Past bookings stay in the history. |
| `d.delete.busy.one` | Видалити не можна: є {n} майбутній запис. Приховайте — клієнти перестануть це бачити, а запис залишиться. | Can't delete: there is {n} upcoming booking. Hide it instead: clients stop seeing it, the booking stays. |
| `d.delete.busy.few` | Видалити не можна: є {n} майбутні записи. Приховайте — клієнти перестануть це бачити, а записи залишаться. | Can't delete: there are {n} upcoming bookings. Hide it instead: clients stop seeing it, the bookings stay. |
| `d.delete.busy.many` | Видалити не можна: є {n} майбутніх записів. Приховайте — клієнти перестануть це бачити, а записи залишаться. | Can't delete: there are {n} upcoming bookings. Hide it instead: clients stop seeing it, the bookings stay. |
| `d.delete.busy.hidden` | Видалити не можна, поки є майбутні записи: {n}. Клієнти цього вже не бачать. | Can't delete while there are upcoming bookings: {n}. Clients no longer see it. |
| `adm.hide` | Приховати | Hide |
| `adm.cat.new` | Нова категорія | New category |
| `adm.cat.edit` | Категорія | Category |
| `adm.cat.empty` | Тут ще немає послуг. | No services here yet. |
| `adm.cat.full` | Видалити можна лише порожню категорію. Спершу перенесіть її послуги. | Only an empty category can be deleted. Move its services first. |
| `adm.ms.title` | Майстри | Pros |
| `adm.ms.add` | Майстер | Pro |
| `adm.ms.new` | Новий майстер | New pro |
| `adm.ms.name` | Ім'я | Name |
| `adm.ms.title_uk` | Посада (UA) | Title (UA) |
| `adm.ms.title_en` | Посада (EN) | Title (EN) |
| `adm.ms.services` | Послуги | Services |
| `adm.ms.services.one` | {n} послуга | {n} service |
| `adm.ms.services.few` | {n} послуги | {n} services |
| `adm.ms.services.many` | {n} послуг | {n} services |
| `adm.ms.visible` | Видимий для клієнтів | Visible to clients |
| `adm.ms.hidden` | Прихований | Hidden |
| `adm.ms.hours` | Графік | Working hours |
| `adm.ms.away` | Майстер не може працювати | Pro unavailable |
| `adm.ms.no_services` | Оберіть хоч одну послугу, інакше клієнти не зможуть записатися. | Choose at least one service, or clients won't be able to book. |
| `t.ms.created` | Майстра додано. Тепер задайте графік. | Pro added. Now set the working hours. |
| `adm.hr.day_off` | Вихідний | Day off |
| `adm.hr.break` | Перерва | Break |
| `adm.hr.breaks` | Перерви | Breaks |
| `adm.hr.remove` | Прибрати | Remove |
| `adm.hr.except` | Вихідні й відпустки | Days off and vacations |
| `adm.hr.except.add` | Вихідний або відпустка | Day off or vacation |
| `adm.hr.except.none` | Винятків немає. | No exceptions. |
| `adm.hr.bad` | Перевірте час: кінець має бути пізніше за початок, а перерви — всередині робочого часу й не накладатися. | Check the times: the end must be after the start, and breaks must be inside working hours without overlapping. |
| `adm.hr.from` | Перший день | First day |
| `adm.hr.to` | Останній день | Last day |
| `adm.hr.close` | Закрити ці дні | Block these days |
| `adm.off.dayoff` | Вихідний | Day off |
| `adm.off.vacation` | Відпустка | Vacation |
| `adm.off.sick` | Хвороба | Illness |
| `adm.off.blocked` | Час закрито | Time blocked |
| `e.hours.busy.one` | Зміна зачіпає {n} запис. Перенесіть його або скористайтеся сценарієм «Майстер не може працювати». | This change affects {n} booking. Move it or use "Pro unavailable". |
| `e.hours.busy.few` | Зміна зачіпає {n} записи. Перенесіть їх або скористайтеся сценарієм «Майстер не може працювати». | This change affects {n} bookings. Move them or use "Pro unavailable". |
| `e.hours.busy.many` | Зміна зачіпає {n} записів. Перенесіть їх або скористайтеся сценарієм «Майстер не може працювати». | This change affects {n} bookings. Move them or use "Pro unavailable". |
| `adm.aw.reason` | Причина (клієнти її не побачать) | Reason (clients won't see it) |
| `adm.aw.sick` | Хвороба | Illness |
| `adm.aw.personal` | Особисті обставини | Personal |
| `adm.aw.other` | Інше | Other |
| `adm.aw.affected` | Зачеплено записів: {n} | Bookings affected: {n} |
| `adm.aw.none` | У ці дні записів немає. Можна просто закрити їх. | No bookings on these days. You can simply block them. |
| `adm.aw.transfer` | Передати: {other_master} | Hand over to {other_master} |
| `adm.aw.cancel` | Скасувати з вибаченням | Cancel with an apology |
| `adm.aw.all_transfer` | Усім — передати, де можливо | Hand over all, where possible |
| `adm.aw.all_cancel` | Усім — скасувати | Cancel all |
| `adm.aw.nobody` | Немає іншого майстра з цими послугами, вільного в цей час. | No other pro with these services is free at this time. |
| `adm.aw.phone` | Клієнт без Telegram і повідомлення не отримає. Попередьте його дзвінком. | This client has no Telegram and won't get a message. Please call them. |
| `adm.aw.cta` | Застосувати й повідомити клієнтів | Apply and notify clients |
| `adm.aw.pick.one` | Залишився {n} запис без рішення | {n} booking left to decide |
| `adm.aw.pick.few` | Залишилося {n} записи без рішення | {n} bookings left to decide |
| `adm.aw.pick.many` | Залишилося {n} записів без рішення | {n} bookings left to decide |
| `adm.aw.bad` | Останній день не може бути раніше за перший. | The last day can't be before the first one. |
| `t.aw.done` | Готово. Час майстра закрито, клієнтам у Telegram надіслано повідомлення. | Done. The pro's time is blocked and clients on Telegram have been messaged. |
| `t.aw.closed` | Час майстра закрито. | The pro's time is blocked. |
| `t.aw.partial` | Не все вдалося: дещо змінилося, поки ви обирали. Перевірте записи, що залишилися. | Some didn't go through: things changed while you were choosing. Check the bookings that are left. |
| `adm.cl.empty` | Клієнтів ще немає. Вони з'являться після першого запису. | No clients yet. They appear after the first booking. |
| `adm.cl.card` | Картка клієнта | Client card |
| `adm.cl.blocked` | Заблоковано | Blocked |
| `adm.cl.spent` | Витрачено | Spent |
| `adm.cl.visits` | Візитів | Visits |
| `adm.cl.no_shows` | Неявок | No-shows |
| `adm.cl.late` | Пізніх скасувань | Late cancellations |
| `adm.cl.bookings` | Записи | Bookings |
| `adm.cl.reviews` | Відгуки | Reviews |
| `adm.cl.bot_blocked` | Не отримує повідомлень (бот заблоковано) | Not receiving messages (bot blocked) |
| `adm.cl.phone_only` | Клієнт без Telegram | Client without Telegram |
| `adm.cl.block` | Заблокувати | Block |
| `adm.cl.unblock` | Розблокувати | Unblock |
| `adm.cl.reset` | Скинути лічильник | Reset counter |
| `d.cl.block` | Заблокувати клієнта {client}? Записуватися онлайн буде не можна. | Block {client}? They won't be able to book online. |
| `d.cl.reset` | {client}: скинути неявки й пізні скасування? Передоплата через них більше не вимагатиметься. | Reset {client}'s no-shows and late cancellations? They will no longer trigger a deposit. |
| `d.keep` | Залишити як є | Keep as is |

### F-A9. Сповіщення адміну (A-08)

Кожне має `[Відкрити]↗` / `[Open]↗` (картка запису в адмінці). У демо під повідомленням рядок _Демо: так отримає адміністратор._ / _Demo: this is what the admin receives._; під повідомленнями майстру — _Демо: так отримає майстер._ / _Demo: this is what the pro receives._

| ID | UA | EN |
|---|---|---|
| MSG-ADM-NEW | 🆕 Новий запис: {client}<br>цитата: {візит}, {phone}<br>{payment_line} | 🆕 New booking: {client}<br>… |
| MSG-ADM-PENDING | 🕓 Запис чекає підтвердження: {client}<br>(те саме) · `[✅ Підтвердити]` `[Відхилити]` | 🕓 Booking awaiting approval: {client} · `[✅ Approve]` `[Decline]` |
| ↳ після натискання (спливаюча відповідь, кнопки дії зникають) | Підтверджено · Відхилено · Запис уже змінено, відкрийте його в адмінці. | Approved · Declined · This booking has already changed, open it in the admin. |
| MSG-ADM-CANCEL | ❌ Скасування: {client}<br>цитата: {візит}<br>Пізнє скасування (якщо після дедлайну)<br>Повернено **{prepay}** (якщо було що) | ❌ Cancelled: {client}<br>…<br>Late cancellation<br>**{prepay}** refunded |
| MSG-ADM-UNANSWERED (до початку візиту салон не відповів, рішення 122) | ⌛ Запис не підтвердили вчасно: {client}<br>цитата: {візит}<br>Повернено **{prepay}** (якщо було що) | ⌛ Not approved in time: {client}<br>… |
| MSG-ADM-RESCH | 🔄 Перенесення: {client}<br>цитата: ~Було: {when}~ (закреслено), {візит} | 🔄 Rescheduled: {client}<br>~Was: {when}~, … |
| MSG-ADM-PAID | 💳 Оплата {amount}<br>цитата: **{client}**, дата й час, {services} | 💳 Payment {amount}<br>… |
| MSG-ADM-REFUND | ↩️ Повернення {amount}<br>цитата та сама | ↩️ Refund {amount}<br>… |
| ↳ автоматичне повернення не вдалося | ⚠️ Не вдалося автоматично повернути {amount}<br>цитата та сама<br>Поверніть вручну в кабінеті monobank. | ⚠️ Couldn't refund {amount} automatically<br>…<br>Please refund it manually in your monobank account. |
| ↳ надійшла не та сума | ⚠️ Надійшла неочікувана сума {amount}<br>цитата та сама<br>Запис не підтверджено. Перевірте оплату в кабінеті monobank. | ⚠️ Unexpected payment of {amount}<br>…<br>The booking is not confirmed. Check the payment in your monobank account. |
| MSG-ADM-REVIEW-LOW | ⚠️ Відгук {stars}★: {client}<br>цитата: Майстер: {master}, «{comment}» | ⚠️ {stars}★ review: {client}<br>Pro: {master}, "{comment}" |
| MSG-ADM-SHEETS-FAIL | Не вдалося оновити Google Sheets. Спробуємо ще раз автоматично. Перевірте доступ до таблиці в налаштуваннях. | Couldn't update Google Sheets. We'll retry automatically. Check spreadsheet access in settings. |

Відхилення pending-запису → клієнту: заголовок «На жаль, салон не зможе прийняти вас» / «Unfortunately, the salon can't see you», цитата {візит}, низ: речення про передоплату (якщо була) і «Оберіть інший час.» / «Please choose another time.» `[Обрати інший час]↗`.

Салон не відповів до початку візиту → запис знімається сам, передоплата повертається. Клієнту — **MSG-UNANSWERED**: заголовок «На жаль, салон не встиг підтвердити ваш запис» / «Unfortunately, the salon didn't confirm your booking in time», решта як при відхиленні. Адмінам — MSG-ADM-UNANSWERED.

### F-A10. Статистика (A-09)

**S-ADM-STATS**: період «Тиждень · Місяць · Свій» / «Week · Month · Custom». Картки з дельтою до попереднього періоду («на 12% більше, ніж минулого тижня» / «12% more than last week»): Записи · Дохід · Середній чек · Скасування · Неявки · Рейтинг. Далі: графік записів по днях, «Топ послуг», «Завантаженість майстрів» (у %). Порожній період: «За цей період записів не було.» / «No bookings in this period.».

**Підписи** (`webapp/src/texts`):

| Ключ | UA | EN |
|---|---|---|
| `adm.tab.stats` | Статистика | Stats |
| `adm.st.week` | Тиждень | Week |
| `adm.st.month` | Місяць | Month |
| `adm.st.custom` | Свій | Custom |
| `adm.st.bad` | Оберіть період до 62 днів. | Pick a period of up to 62 days. |
| `adm.st.empty` | За цей період записів не було. | No bookings in this period. |
| `adm.st.revenue` | Дохід | Revenue |
| `adm.st.revenue_note` | Проведені й заплановані візити, оплата на місці | Completed and planned visits, paid at the salon |
| `adm.st.revenue_split` | Онлайн {paid} · на місці {due} | Online {paid} · at the salon {due} |
| `adm.st.vs_week` | на {n}% більше / менше, ніж минулого тижня | {n}% more / less than last week |
| `adm.st.vs_month` | на {n}% більше / менше, ніж минулого місяця | {n}% more / less than last month |
| `adm.st.vs_prev` | на {n}% більше / менше, ніж за попередній період | {n}% more / less than the previous period |
| `adm.st.was` | було {value} | was {value} |
| `adm.st.per_day` | Записи за днями | Bookings per day |
| `adm.st.bookings` | Записи | Bookings |
| `adm.st.avg` | Середній чек | Average bill |
| `adm.st.cancelled` | Скасування | Cancellations |
| `adm.st.no_shows` | Неявки | No-shows |
| `adm.st.rating` | Рейтинг | Rating |
| `adm.st.load` | Завантаженість майстрів | Team load |
| `adm.st.top` | Топ послуг | Top services |

### F-A11. Google Sheets (A-10)

«Ще → Google Sheets»: крок 1 «Створіть таблицю й надайте доступ редактора для {service_email}» `[Скопіювати адресу]`; крок 2 «Вставте посилання на таблицю»; `[Перевірити й підключити]` → «Підключено. Нові й змінені записи з'являтимуться за хвилину.» / помилка «Немає доступу до таблиці. Перевірте, чи надали доступ редактора для {service_email}.». Колонки: ID (прихована) · Дата · Час · Клієнт · Послуги · Майстер · Статус · Сума · Оплачено · Телефон · Джерело · Створено.

У демо замість кроків — «У демо записи потрапляють у спільну таблицю за хвилину. Імена й телефони приховано.» і `[Відкрити таблицю]` (рішення 72).

**Підписи** (`webapp/src/texts`):

| Ключ | UA | EN |
|---|---|---|
| `adm.sh.title` | Google Sheets | Google Sheets |
| `adm.sh.step1` | Створіть таблицю й надайте доступ редактора для {service_email} | Create a spreadsheet and give editor access to {service_email} |
| `adm.sh.copy` | Скопіювати адресу | Copy address |
| `adm.sh.step2` | Вставте посилання на таблицю | Paste the spreadsheet link |
| `adm.sh.connect` | Перевірити й підключити | Check and connect |
| `adm.sh.connected` | Підключено. Нові й змінені записи з'являтимуться за хвилину. | Connected. New and changed bookings will appear within a minute. |
| `adm.sh.no_access` | Немає доступу до таблиці. Перевірте, чи надали доступ редактора для {service_email}. | No access to the spreadsheet. Check that {service_email} has editor access. |
| `adm.sh.bad_link` | Це не схоже на посилання Google Sheets. | This doesn't look like a Google Sheets link. |
| `adm.sh.demo` | У демо записи потрапляють у спільну таблицю за хвилину. Імена й телефони приховано. | In the demo, bookings appear in a shared spreadsheet within a minute. Names and phones are hidden. |
| `adm.sh.failing` | Останнє оновлення таблиці не вдалося. Спробуємо ще раз автоматично. | The last spreadsheet update failed. We'll retry automatically. |
| `adm.sh.open` | Відкрити таблицю | Open spreadsheet |
| `adm.sh.change` | Підключити іншу таблицю | Connect another spreadsheet |
| `adm.sh.off` | Експорт у таблицю ще не ввімкнено. | Spreadsheet export is not enabled yet. |

**Вміст таблиці** (`src/texts`):

| Ключ | UA | EN |
|---|---|---|
| `sheet.col.id` | ID | ID |
| `sheet.col.created` | Створено | Created |
| `sheet.col.date` | Дата | Date |
| `sheet.col.time` | Час | Time |
| `sheet.col.client` | Клієнт | Client |
| `sheet.col.phone` | Телефон | Phone |
| `sheet.col.services` | Послуги | Services |
| `sheet.col.master` | Майстер | Pro |
| `sheet.col.total` | Сума, грн | Total, UAH |
| `sheet.col.paid` | Оплачено, грн | Paid, UAH |
| `sheet.col.status` | Статус | Status |
| `sheet.col.source` | Джерело | Source |
| `sheet.status.pending_payment` | Очікує оплати | Awaiting payment |
| `sheet.status.pending_approval` | Очікує підтвердження | Awaiting approval |
| `sheet.status.confirmed` | Підтверджено | Confirmed |
| `sheet.status.completed` | Відбувся | Completed |
| `sheet.status.no_show` | Неявка | No-show |
| `sheet.status.cancelled_client` | Скасував клієнт | Cancelled by client |
| `sheet.status.cancelled_salon` | Скасував салон | Cancelled by salon |
| `sheet.status.expired` | Не оплачено вчасно | Not paid in time |
| `sheet.source.telegram` | Telegram | Telegram |
| `sheet.source.phone` | Телефон | Phone |
| `sheet.anonymous` | Клієнт #{n} | Client #{n} |
| `sheet.service` | Послуга | Service |
| `sheet.master` | Майстер | Pro |

### F-A12. Налаштування (A-11) і клієнти (A-12)

Налаштування — групи: «Салон» (назва, опис, адреса, координати, телефон, Instagram, часовий пояс, мова Google-таблиці — лише production), «Мова застосунку» (особиста, для самого адміна), «Запис» (крок слотів, буфер, горизонт, мінімальний час до запису, ручне підтвердження), «Скасування» (дедлайн N год), «Оплата» (режим, сума або %), «Захист від неявок» (ліміт майбутніх записів, поріг для передоплати), «Адміни» (`[Запросити адміна]`), «Ніша» (лише demo, з етапу 10). Першою йде група «Стиль». Кожна зміна зберігається одразу з тостом «Збережено» / «Saved».

Клієнти: пошук, картка (контакт, записи, витрачено, лічильники, відгуки), дії «Заблокувати» / «Розблокувати» / «Скинути лічильник» з підтвердженням: «Заблокувати клієнта {client}? Записуватися онлайн буде не можна.» / «Block {client}? They won't be able to book online.».

**Підписи налаштувань** (`webapp/src/texts`):

| Ключ | UA | EN |
|---|---|---|
| `adm.set.title` | Налаштування | Settings |
| `adm.set.style` | Стиль | Style |
| `adm.set.salon` | Салон | Salon |
| `adm.set.name` | Назва | Name |
| `adm.set.about_uk` | Опис українською | Description in Ukrainian |
| `adm.set.about_en` | Опис англійською | Description in English |
| `adm.set.address` | Адреса | Address |
| `adm.set.address_en` | Адреса англійською | Address in English |
| `adm.set.geo` | Координати | Coordinates |
| `adm.set.geo_hint` | Для кнопки «Маршрут». У Google Картах затисніть точку й скопіюйте числа. | For the Directions button. Press and hold the place in Google Maps and copy the numbers. |
| `adm.set.bad_geo` | Потрібні два числа через кому, наприклад 50.4501, 30.5234. | Enter two numbers separated by a comma, like 50.4501, 30.5234. |
| `adm.set.phone` | Телефон | Phone |
| `adm.set.instagram` | Instagram | Instagram |
| `adm.set.bad_instagram` | Перевірте назву акаунта Instagram. | Check the Instagram account name. |
| `adm.set.tz` | Часовий пояс | Time zone |
| `adm.set.app_lang` | Мова застосунку | App language |
| `adm.set.app_lang_hint` | Лише для вас. Клієнти обирають мову у своєму профілі. | Only for you. Clients choose theirs in their profile. |
| `adm.set.lang` | Мова Google-таблиці | Google Sheets language |
| `adm.set.booking` | Запис | Booking |
| `adm.set.step` | Крок часу | Time step |
| `adm.set.step_hint` | Клієнт бачитиме час: {times}… | Clients will see: {times}… |
| `adm.set.buffer` | Перерва між записами | Break between bookings |
| `adm.set.horizon` | Запис наперед | Bookable ahead |
| `adm.set.lead` | Найпізніше до візиту | Latest before the visit |
| `adm.set.manual` | Підтверджувати записи вручну | Approve bookings manually |
| `adm.set.days.one` | {n} день | {n} day |
| `adm.set.days.few` | {n} дні | {n} days |
| `adm.set.days.many` | {n} днів | {n} days |
| `adm.set.cancel` | Скасування | Cancellation |
| `adm.set.deadline` | За скільки до візиту можна скасувати безкоштовно | Free cancellation: how long before the visit |
| `adm.set.until_start` | Будь-коли | Any time |
| `adm.set.deadline_hint` | Діє для нових записів. Після цього часу скасування вважається пізнім. | Applies to new bookings. A later cancellation counts as late. |
| `adm.set.pay` | Оплата | Payment |
| `adm.set.pay_mode` | Як платять клієнти | How clients pay |
| `adm.set.pay_type` | Розмір передоплати | Deposit size |
| `adm.set.pay_type.percent` | Відсоток | Percent |
| `adm.set.pay_type.fixed` | Сума | Amount |
| `adm.set.pay_value` | Скільки платити наперед | How much to pay in advance |
| `adm.set.pay_hint` | Діє для нових записів. Для окремої послуги можна задати інше в її картці. | Applies to new bookings. A service can have its own rule in its card. |
| `adm.set.pay_hint_onsite` | Передоплату платять лише клієнти з неявками й за послуги, де її ввімкнено в картці. | Only clients with no-shows pay a deposit, and services where it is switched on in the card. |
| `adm.set.guard` | Захист від неявок | No-show protection |
| `adm.set.max_active` | Активних записів на клієнта | Active bookings per client |
| `adm.set.threshold` | Неявок, після яких лише передоплата | No-shows before prepayment only |
| `adm.set.admins` | Адміни | Admins |

## 4. Майстер (M-01, M-02)

Головний екран майстра — **S-MASTER-DAY**: «Мій день» / «My day» і «Мій тиждень» / «My week». Угорі картка «Далі, за {n} хв» / «Next, in {n} min» (за годину й більше — «Далі, о {time}» / «Next, at {time}») або «Зараз у вас, ще {n} хв» / «With you now, {n} min left» з `[Подзвонити]`, нижче день у масштабі часу. «Прийшов / Не прийшов» — у картці запису після початку. Порожньо: «Сьогодні записів немає.» / «No bookings today.»; день тижня без візитів — «Записів немає» / «No bookings».

| ID | UA | EN |
|---|---|---|
| MSG-M-NEW | 🆕 До вас записалися: {client}<br>цитата: {візит} без майстра | 🆕 New booking: {client} |
| MSG-M-CANCEL | ❌ Скасовано: {client}<br>цитата та сама | ❌ Cancelled: {client} |
| MSG-M-RESCH | 🔄 Перенесено: {client}<br>цитата: ~Було: {when}~ (закреслено), {візит} без майстра | 🔄 Moved: {client} |
| MSG-M-DIGEST (20:00) | 📋 Завтра, {date}: {n} записів<br>цитата: **{time}** — {client}, {services_short}<br>… | 📋 Tomorrow, {date}: {n} bookings<br>… |
| ↳ інші числа | 📋 Завтра, {date}: {n} запис · 📋 Завтра, {date}: {n} записи | 📋 Tomorrow, {date}: {n} booking |
| MSG-M-DIGEST-EMPTY | Завтра записів немає. Гарного вечора! | No bookings tomorrow. Have a nice evening! |

## 5. Демо-режим (D-01…D-06)

### F-D1. Створення пісочниці

Перше відкриття бота → сервер створює салон пресету «Салон краси» з демо-даними (≤ 2 с), користувач = клієнт, адмін і майстер «Оксана» цього салону. Поки створюється — скелетон S-HOME.

### F-D2. Перемикач ролей і ніші

У demo — капсула «Демо» / «Demo» на головних екранах кожної ролі (у профілі клієнта — рядок «Подивитися як»), не під час запису → аркуш:

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Подивитися як | View as |
| Ролі | Клієнт — записується · Адміністратор — керує салоном · Майстер — бачить свій розклад | Client — books · Admin — runs the salon · Pro — sees their schedule |
| Ніша | Салон краси · Барбершоп · СТО · Косметологія | Beauty salon · Barbershop · Car service · Cosmetology |
| Під нішами | Зміна ніші замінить демо-дані: послуги, майстрів і записи. | Switching niche replaces demo data: services, pros and bookings. |
| Стиль | Пудра · Шавлія · Пісок (типовий для ніші; можна змінити окремо) | Powder · Sage · Sand |
| T-NICHE | Готово: тепер це {salon_name} | Done: this is now {salon_name} |

Той самий вибір ніші — у «Ще → Налаштування» (лише demo). 

### F-D3. Скидання

- Щодня: демо-день починається о 04:00 за Києвом, дані оновлюються при першому відкритті застосунку цього дня — тихо, без повідомлень. Кнопки в чаті нічого не скидають. Ніша й мова залишаються.
- Вручну: «Ще → Скинути демо» → **D-RESET**: «Повернути демо-дані до початкового стану? Ваші записи й зміни зникнуть.» `[Скинути]` `[Скасувати]` / «Reset demo data? Your bookings and changes will be removed.» `[Reset]` `[Cancel]` → T «Демо-дані оновлено» / «Demo data refreshed».
- Якщо клієнт відкрив екран запису, який уже скинуто: «Цей запис був у демо до оновлення даних. Створіть новий — це швидко.» / «This booking existed before the demo was refreshed. Make a new one — it's quick.».

### F-D4. Контакт розробника (D-05)

**MSG-DEV** і екран «Профіль → Хочу такого бота»:

| | UA | EN |
|---|---|---|
| text | Хочете такого бота для свого бізнесу? Налаштую під вас за кілька днів: ваші послуги, майстри, оплата й нагадування. Код і дані — ваші, без абонплати. | Want a bot like this for your business? I'll set it up in a few days: your services, pros, payments and reminders. You own the code and data — no subscription. |
| кнопки | `[Написати в Telegram]🔗` `[Freelancehunt]🔗` + інші з `CONTACT_LINKS` | `[Message on Telegram]` `[Freelancehunt]` … |

**MSG-DEMO-BUSY** і екран замість застосунку — коли денний ліміт нових пісочниць вичерпано (`08` §3.4): «Демо зараз перевантажене, спробуйте за годину.» / «The demo is overloaded right now. Try again in an hour.» + кнопки MSG-DEV.

Денний запас змін одного відвідувача вичерпано (`08` §3.4) — тост «Забагато змін у демо за сьогодні. Продовжте завтра.» / «Too many changes in the demo today. Carry on tomorrow.». Дивитися все можна й далі.

### F-D5. Сповіщення в демо

Усі адмінські й майстерські повідомлення приходять відвідувачу з рядком-позначкою (F-A9). Повідомлення майстру — за кожного майстра, з іменем: _Демо: так отримає майстер {master}._ / _Demo: this is what {master} receives._ (рішення 120). Нагадування в демо приходять за реальним розкладом; щоб показати їх одразу, в S-ADM-BOOKING (лише demo) є кнопка «Надіслати нагадування зараз» / «Send reminder now». Приходить MSG-R24; тост — «Нагадування вже в чаті з ботом» / «The reminder is in your chat with the bot».

Дайджест (MSG-M-DIGEST) у демо приходить лише тим, хто заходив у застосунок за останні 24 год.

### F-D6. Звіт розробнику (MSG-REPORT)

Щодня о 09:00 за Києвом на `DEV_TELEGRAM_ID`, за вчорашню добу. Рядок про пісочниці — лише в demo. Ліміти D1 рахуються за добу UTC.

| Рядок | UA | EN |
|---|---|---|
| Заголовок | 📊 Slotiva, {date} | 📊 Slotiva, {date} |
| Пісочниці | Нові пісочниці: {n} | New sandboxes: {n} |
| Записи | Записи: {n} | Bookings: {n} |
| Оплати | Оплати: {n} на {amount} | Payments: {n} for {amount} |
| Помилки | Помилки: {n} | Errors: {n} |
| Ліміти | D1: записано {written} з {written_max} ({written_pct}%), прочитано {read} з {read_max} ({read_pct}%) | D1: {written} of {written_max} rows written ({written_pct}%), {read} of {read_max} read ({read_pct}%) |
| ↳ немає токена | D1: ліміти не підключено | D1: usage is not connected |
| ↳ Cloudflare не відповів | D1: аналітика Cloudflare не відповіла | D1: Cloudflare analytics didn't respond |

### F-D7. Нова людина в демо (MSG-VISITOR)

Лише в demo, одразу після першого входу людини (бот або застосунок), на `DEV_TELEGRAM_ID`. Без імені, юзернейма, ID і фото. Про одну людину — один раз; про самого розробника — ні. Після 50 за добу сповіщення зупиняються до наступного дня.

| Рядок | UA | EN |
|---|---|---|
| Заголовок | 👀 Нова людина в демо | 👀 Someone new in the demo |
| Звідки | Звідки: {source} | From: {source} |
| ↳ немає мітки | Звідки: посилання без мітки | From: a link without a label |
| Мова (українська) | Мова: українська | Language: Ukrainian |
| Мова (будь-яка інша) | Мова: англійська | Language: English |
| Лічильник | Сьогодні: {today}, усього: {total} | Today: {today}, total: {total} |
| ↳ 50-те за добу | На сьогодні це останнє сповіщення. Решту порахує ранковий звіт. | This is the last alert for today. The morning report will count the rest. |

## 6. Граничні випадки

| # | Випадок | Що бачить клієнт | Що бачить адмін | Що робить система |
|---|---|---|---|---|
| E1 | **Слот зайняли, поки клієнт обирав** | На S-CONFIRM: «Цей час щойно зайняли. Ось найближчі вільні:» + 3 слоти того ж майстра (або будь-якого, якщо «будь-який») + «Інша дата» | Нічого | Запис створюється в одній транзакції з перевіркою перетину; другий запит отримує `409 SLOT_TAKEN` і список альтернатив |
| E2 | **Майстер захворів** | MSG-MASTER-CHANGED або MSG-MASTER-SICK (F-A8) | S-ADM-AFFECTED | Масова операція; повернення передоплат; виняток у графіку |
| E3 | **Клієнт не прийшов** | Нічого. Якщо лічильник досяг порогу, наступний запис — з T-PREPAY-REQUIRED | `[Не прийшов]` → T-NOSHOW | `no_show`, лічильник +1, передоплата не повертається, відгук не запитується |
| E4 | **Оплата не пройшла** | MSG-PAY-FAIL, слот утримується до кінця 15 хв | Нічого (лише при успіху — MSG-ADM-PAID) | Статус платежу `failed`, можна створити новий рахунок для того ж запису |
| E5 | **Оплата прийшла після 15 хв** | Якщо слот ще вільний — запис підтверджено (MSG-BOOKED). Якщо зайнятий — «Оплата надійшла, але час уже зайняли. Гроші повертаємо автоматично. Оберіть інший час.» / «Your payment arrived, but the slot was taken. We're refunding you automatically. Please choose another time.» | MSG-ADM-PAID або MSG-ADM-REFUND | Ідемпотентна обробка вебхука; автоповернення |
| E6 | **Клієнт в іншому часовому поясі** | Плашка на S-TIME; у повідомленнях — час салону без назви міста (рішення 130) | Нічого | Слоти рахуються в TZ салону; TZ пристрою береться з браузера Mini App лише для плашки |
| E7 | Подвійне натискання CTA | Один запис | Одне сповіщення | Ключ ідемпотентності на запит створення |
| E8 | Клієнт закрив Mini App посеред запису | Після повернення — Головна з карткою «Продовжити запис», тап веде на той самий крок із вибраним (якщо ≤ 30 хв і вибрано хоч одну послугу) | — | Чернетка в `localStorage`/`CloudStorage` |
| E9 | Ціна змінилась під час запису | На S-CONFIRM — нова ціна й T «Ціну оновлено: {price}» / «Price updated: {price}» | — | Ціни перечитуються при відкритті S-CONFIRM; у записі фіксується ціна на момент створення |
| E10 | Послугу приховали / майстра видалили з майбутніми записами | Записи лишаються в силі | Попередження перед дією: «{n} майбутніх записів залишаться. Перенесіть їх, якщо потрібно.» | Soft-delete |
| E11 | Клієнт заблокував бота | — | У картці клієнта: «Не отримує повідомлень (бот заблоковано)» / «Not receiving messages (bot blocked)» | Telegram 403 → прапорець `bot_blocked`, нагадування не повторюються |
| E12 | Запис менш ніж за 24 год | MSG-R24 не приходить, MSG-R2 приходить | — | Прапорець `r24` ставиться одразу |
| E13 | Запис менш ніж за 2 год | Жодного нагадування | — | Обидва прапорці одразу |
| E14 | Перенесення після нагадувань | Нові нагадування для нового часу | — | Прапорці скидаються |
| E15 | Перехід на літній/зимовий час | Слоти коректні, без «зниклої» чи подвійної години | — | Розрахунок у TZ салону: Київ — за правилом переведення годинників (рішення 128), інші міста — через бібліотеку з базою tz; тести |
| E15а | «Перенести» зі старого повідомлення, коли дедлайн минув | Одразу тост «Перенести вже не можна: до візиту лишилося замало часу.» / «It's too late to reschedule: the visit is too soon.» і «Мої записи» | Нічого | Без змін |
| E16 | Застарілий initData (Mini App відкрито > 24 год) | «Сесія застаріла. Закрийте й відкрийте застосунок ще раз.» / «Session expired. Close and reopen the app.» | — | `401 INIT_DATA_EXPIRED` |
| E17 | Немає мережі | T «Не вдалося з'єднатися. Перевірте інтернет і спробуйте ще раз.» + `[Спробувати ще раз]`; оптимістична зміна відкочується | — | — |
| E18 | Сервер недоступний / невідома помилка | «Щось пішло не так з нашого боку. Спробуйте за хвилину.» / «Something went wrong on our side. Please try again in a minute.» | — | Помилка логується з request ID |
| E18a | Забагато дій поспіль (ліміт за хвилину, `08` §3.4) | «Забагато дій поспіль. Зачекайте хвилину й спробуйте ще раз.» / «Too many actions in a row. Wait a minute and try again.» | — | `429 RATE_LIMITED`, дію не виконано |
| E19 | Клієнт пише боту довільний текст (не коментар до відгуку) | «Я поки вмію лише записувати 🙂 Натисніть кнопку нижче або напишіть салону.» / «I can only handle bookings for now 🙂 Tap the button below or message the salon.» `[📅 Записатися]↗` | — | — |
| E20 | Адмін змінює графік із записами | — | Блок із поясненням (F-A7) | — |
| E21 | Два адміни редагують одне й те саме | — | Другий бачить «Дані змінилися, оновили екран.» / «Data changed, screen refreshed.» | Версія запису (optimistic locking) |
| E22 | Ліміт cron/нагадування запізнилося | Нагадування за 24 год приходить не пізніше ніж через 5 хв після цільового часу; за 2 год — теж | — | Вікно вибірки «due ≤ now», ідемпотентні прапорці |
