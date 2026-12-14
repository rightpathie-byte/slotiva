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
| Картка найближчого запису | Ваш запис · {date}, {time} · {services_short} · {master} | Your booking · … |
| CTA | Записатися | Book now |
| Секція | Популярні послуги | Popular services |
| Продовжити (є чернетка, E8) | Продовжити запис · {services_short} | Continue booking · {services_short} |
| Повторити | Повторити минулий візит · {services_short} | Repeat last visit · {services_short} |
| Таб-бар | Головна · Мої записи · Профіль | Home · Bookings · Profile |
| Футер | Працює на Slotiva | Powered by Slotiva |

### F-C2. Запис (C-02…C-06)

Індикатор угорі: «Крок {n} з 4» / «Step {n} of 4» (Послуги → Майстер → Час → Підтвердження). Назад — системна кнопка Telegram `BackButton`.

**S-SERVICES**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Оберіть послуги | Choose services |
| Підзаголовок | До 3 послуг за один візит | Up to 3 services per visit |
| Рядок послуги | {name} · {duration} · {price} | same |
| Бейдж | Передоплата | Deposit |
| Нижня панель | {n} {послуга/послуги/послуг} · {duration} · {price} | {n} service(s) · {duration} · {price} |
| CTA | Далі | Next |
| T-LIMIT3 | Можна обрати до 3 послуг за візит | You can pick up to 3 services per visit |

**S-MASTER**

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
| Заголовок | Оберіть дату й час | Choose date and time |
| Групи | Ранок · День · Вечір (до 12:00 / 12:00–17:00 / після 17:00) | Morning · Afternoon · Evening |
| Плашка часового поясу | Час указано за {city}. У вас зараз {local_time}. | Times are in {city} time. It's {local_time} where you are. |
| День без слотів | На цей день вільного часу немає. Найближчий — {date}. | No free time on this day. Nearest: {date}. |
| Кнопка | Показати {date} | Show {date} |
| Усе зайнято | Найближчі 30 днів усе зайнято. Напишіть салону — спробуємо знайти час. | Fully booked for the next 30 days. Message the salon and we'll try to find a time. |
| CTA після вибору слоту | Далі · {time} | Next · {time} |

**S-CONTACT** (лише якщо телефону ще немає; кнопка викликає `WebApp.requestContact()`)

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Як з вами зв'язатися? | How can we reach you? |
| Текст | Телефон потрібен, щоб майстер міг попередити вас, якщо щось зміниться. Реклами не надсилаємо. | We need your phone so the pro can reach you if anything changes. No ads, ever. |
| CTA | Поділитися контактом | Share contact |
| Після відмови | Без телефону записатися не вийде. Натисніть кнопку ще раз, коли будете готові. | You can't book without a phone number. Tap the button again when you're ready. |
| Поле | Ім'я | Name |

**S-CONFIRM**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Перевірте запис | Check your booking |
| Рядки | Послуги · Майстер · Дата · Час · Тривалість · Вартість | Services · Pro · Date · Time · Duration · Price |
| Адреса | 📍 {address} `[Маршрут]` | 📍 {address} `[Directions]` |
| Ім'я й телефон | {client_name} · {phone} `[Змінити]` | … `[Edit]` |
| Передоплата | Зараз: {prepay} · на місці: {rest} | Now: {prepay} · at the salon: {rest} |
| Правило | Безкоштовне скасування й перенесення — до {deadline_date} {deadline_time}. | Free cancellation and rescheduling until {deadline_date} {deadline_time}. |
| CTA (без оплати) | Записатися на {time} | Book for {time} |
| CTA (з оплатою) | Оплатити {prepay} і записатися | Pay {prepay} and book |
| CTA (повна оплата) | Оплатити {price} і записатися | Pay {price} and book |

**Після натискання CTA (без оплати):** запис `confirmed` → **S-SUCCESS** + **MSG-BOOKED** + сповіщення адміну/майстру.

**S-SUCCESS**

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Готово! | You're booked! |
| Текст | Чекаємо вас {date_full} о {time}. | See you on {date_full} at {time}. |
| Кнопки | Додати в календар · Мої записи · На головну | Add to calendar · My bookings · Home |

**MSG-BOOKED**

| | UA | EN |
|---|---|---|
| text | ✅ Записали вас!<br>{services}<br>{master}<br>{date} · {time_range}<br>📍 {address}<br>{payment_line} | ✅ You're booked!<br>… |
| `{payment_line}` | Оплата на місці: {price} / Передоплату {prepay} отримано, на місці: {rest} / Оплачено повністю | Pay at the salon: {price} / Deposit {prepay} received, at the salon: {rest} / Fully paid |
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
| Текст | Час за вами ще {mm:ss}. Можна повернутися на сторінку оплати. | Your slot is held for {mm:ss}. You can go back to the payment page. |
| Кнопки | Повернутися до оплати · Скасувати | Back to payment · Cancel |
| Демо-плашка | Демо: гроші не списуються. Тестова картка: {test_card} | Demo: no real money is charged. Test card: {test_card} |

**MSG-PAY-FAIL** (і той самий текст на S-PAY-WAIT)

| | UA | EN |
|---|---|---|
| text | Оплата не пройшла — гроші не списано. Спробуйте ще раз або іншу картку. Час за вами ще {mm} хв. | The payment didn't go through — you weren't charged. Try again or use another card. Your slot is held for {mm} more min. |
| `[Спробувати ще раз]` | 💳 Спробувати ще раз | 💳 Try again |
| `[Оплачу на місці]` (якщо дозволено) | Оплачу на місці | I'll pay at the salon |

**MSG-PAY-EXPIRED**

| | UA | EN |
|---|---|---|
| text | Ми не дочекалися оплати, тож звільнили час. Запишіться знову — це швидко. | We didn't receive the payment, so the slot was released. Book again — it's quick. |
| `[Записатися знову]↗` | Записатися знову | Book again |

### F-C4. Нагадування (C-08)

**MSG-R24** (за 24 год; не надсилається, якщо запис створено пізніше ніж за 24 год до візиту)

| | UA | EN |
|---|---|---|
| text | ⏰ Завтра о {time} — {services_short} у {salon_short}. Усе в силі? | ⏰ Tomorrow at {time} — {services_short} at {salon_short}. Still on? |
| `[Підтверджую]` | ✅ Підтверджую | ✅ I'll be there |
| `[Перенести]↗` | Перенести | Reschedule |
| `[Скасувати]` | Скасувати | Cancel |

**MSG-R2** (за 2 год)

| | UA | EN |
|---|---|---|
| text | Через 2 години чекаємо вас у {salon_short}: {services_short}, майстер {master}. | See you at {salon_short} in 2 hours: {services_short} with {master}. |
| Кнопки | `[📍 Маршрут]🔗` `[Перенести]↗` `[Скасувати]` | `[📍 Directions]` `[Reschedule]` `[Cancel]` |

Якщо до візиту < дедлайну — кнопка `[Перенести]` не показується, а `[Скасувати]` веде на D-CANCEL-LATE.

**Відповіді на кнопки:**

| Дія | Результат | UA | EN |
|---|---|---|---|
| Підтверджую | Позначка `client_confirmed`, кнопки зникають | Дякуємо, чекаємо! | Thanks, see you soon! |
| Скасувати | Повідомлення замінюється на D-CANCEL (inline) | (див. F-C5) | |

### F-C5. Мої записи, перенесення, скасування (C-09)

**S-MY**

| Елемент | UA | EN |
|---|---|---|
| Таби | Майбутні · Минулі | Upcoming · Past |
| Картка | {date}, {time} · {services_short} · {master} · статус | same |
| Статуси | Підтверджено · Очікує оплати · Очікує підтвердження · Скасовано · Відбувся · Неявка | Confirmed · Awaiting payment · Awaiting approval · Cancelled · Completed · No-show |
| Кнопки (майбутні) | Перенести · Скасувати | Reschedule · Cancel |
| Кнопки (минулі) | Записатися знову · Оцінити (якщо ще не оцінено) | Book again · Rate |
| Порожньо (майбутні) | Записів поки немає. Оберіть зручний час — це пів хвилини. | No bookings yet. Pick a time — it takes half a minute. |
| Порожньо CTA | Записатися | Book now |
| Порожньо (минулі) | Тут з'являться ваші візити. | Your past visits will appear here. |

**Перенесення:** S-TIME із заголовком «Перенесення запису» / «Reschedule» і тими самими послугами та майстром (можна змінити майстра) → **D-RESCH**:

| | UA | EN |
|---|---|---|
| текст | Перенести з {old_date} {old_time} на {new_date} {new_time}? | Move from {old_date} {old_time} to {new_date} {new_time}? |
| CTA | Перенести на {new_time} | Move to {new_time} |
| Відміна | Залишити як було | Keep as is |

Після — **MSG-RESCHEDULED**: «🔄 Перенесли ваш запис: {date} · {time_range}, {master}.» / «🔄 Your booking was moved: {date} · {time_range}, {master}.» Прапорці нагадувань скидаються. Передоплата переходить на новий запис.

**D-CANCEL** (до дедлайну)

| | UA | EN |
|---|---|---|
| текст | Скасувати запис на {date} о {time}? | Cancel your booking on {date} at {time}? |
| рядок про гроші (якщо є передоплата) | Передоплату {prepay} повернемо на картку. | We'll refund your {prepay} deposit to your card. |
| CTA (червона) | Скасувати запис | Cancel booking |
| Відміна | Залишити | Keep it |

**D-CANCEL-LATE** (після дедлайну)

| | UA | EN |
|---|---|---|
| текст | До візиту менше {N} год, тому передоплата {prepay} не повертається. Скасувати запис? | Your visit is less than {N} h away, so the {prepay} deposit is non-refundable. Cancel anyway? |
| без передоплати | До візиту менше {N} год. Скасувати запис? Будь ласка, наступного разу скасовуйте раніше. | Your visit is less than {N} h away. Cancel anyway? Please cancel earlier next time. |
| CTA / Відміна | Скасувати запис / Залишити | Cancel booking / Keep it |

**MSG-CANCELLED**

| Випадок | UA | EN |
|---|---|---|
| з поверненням | Скасували запис. Передоплату {prepay} повернемо на картку протягом кількох хвилин. | Booking cancelled. Your {prepay} deposit will be refunded within minutes. |
| без передоплати / пізно | Скасували запис. Будемо раді бачити вас іншим разом. | Booking cancelled. Hope to see you another time. |
| кнопка | `[Записатися знову]↗` Записатися знову | Book again |

### F-C6. Відгук і повторний запис (C-10, C-11)

1. Через 2 год після кінця `completed`-запису — **MSG-REVIEW**.
2. Оцінка → **MSG-REVIEW-THANKS** (4–5) або **MSG-REVIEW-SORRY** (1–3) і очікування коментаря 24 год (наступне текстове повідомлення клієнта = коментар).

**MSG-REVIEW**: «Як вам візит до {master}? Оцініть від 1 до 5 — це допоможе нам ставати кращими.» / «How was your visit with {master}? Rate it from 1 to 5 — it helps us improve.» Кнопки в один ряд: `[1]` `[2]` `[3]` `[4]` `[5]` (текст кнопки: «⭐ 5» тощо).

| ID | UA | EN | Кнопки |
|---|---|---|---|
| MSG-REVIEW-THANKS | Дякуємо! Якщо хочете, напишіть пару слів для {master} у відповідь. | Thank you! Feel free to reply with a few words for {master}. | `[Записатися знову]↗` · `[Пропустити]` |
| MSG-REVIEW-SORRY | Шкода, що візит не був ідеальним. Розкажіть у відповідь, що сталося, — адміністратор прочитає особисто. | Sorry your visit wasn't perfect. Reply and tell us what happened — the manager will read it personally. | `[Пропустити]` |
| MSG-REVIEW-COMMENT-OK | Дякуємо, передали! | Thanks, we've passed it on! | `[Записатися знову]↗` |
| MSG-REVIEW-SKIP | Добре! Дякуємо за оцінку. | Got it! Thanks for rating. | — |

### F-C7. Мова (C-12)

`/lang` → **MSG-LANG**: «Оберіть мову / Choose language» `[🇺🇦 Українська]` `[🇬🇧 English]` → «Готово, тепер Українською.» / «Done, switched to English.». У Mini App — Профіль → Мова, перемикання без перезапуску.

### F-C8. Обмеження (C-13)

| ID | Коли | UA | EN |
|---|---|---|---|
| T-LIMIT-ACTIVE | ліміт майбутніх записів | У вас уже {n} майбутні записи. Щоб додати новий, скасуйте один або дочекайтеся візиту. | You already have {n} upcoming bookings. Cancel one or wait until a visit has passed. |
| S-BLOCKED | клієнт заблокований (на S-SERVICES замість списку) | На жаль, онлайн-запис для вас недоступний. Зв'яжіться із салоном — ми все вирішимо. | Online booking isn't available for you. Please contact the salon and we'll sort it out. |
| T-PREPAY-REQUIRED | лічильник ≥ порогу (на S-CONFIRM, опція «на місці» прихована) | Для вашого запису потрібна передоплата. Вона зараховується у вартість послуги. | A deposit is required for your booking. It counts toward the service price. |

## 3. Адміністратор

### F-A1. Вхід (A-01)

- Prod: deep link `admin` або `[Адмінка]` у профілі, видно лише адмінам. Сторонній користувач, що відкрив `admin`, бачить головну клієнта без помилки.
- Demo: `[⚙️ Увійти як адмін (демо)]` → **S-ADM-HOME**; угорі перемикач ролей (F-D2).

**S-ADM-HOME** (таб-бар адміна: Розклад · Клієнти · Статистика · Ще)

| Елемент | UA | EN |
|---|---|---|
| Сьогодні | Сьогодні: {n} записів · {revenue} очікується | Today: {n} bookings · {revenue} expected |
| Наступний | Далі: {time} · {client} · {master} | Next: {time} · {client} · {master} |
| Таби | Розклад · Клієнти · Статистика · Ще | Schedule · Clients · Stats · More |
| «Ще» | Послуги · Майстри · Графіки · Налаштування · Google Sheets · Скинути демо (demo) | Services · Pros · Working hours · Settings · Google Sheets · Reset demo |

### F-A2. Розклад (A-02)

**S-ADM-SCHEDULE**: перемикач «День / Тиждень» / «Day / Week»; дата з стрілками й свайпом; кнопка «Сьогодні» / «Today». День: колонки майстрів, шкала 15 хв, записи кольором статусу, перерви й закритий час заштриховані. Тап по запису → **S-ADM-BOOKING**.

**S-ADM-BOOKING**

| Елемент | UA | EN |
|---|---|---|
| Шапка | {client} · {phone} `[Подзвонити]` `[Написати]` | … `[Call]` `[Message]` |
| Рядки | Послуги · Майстер · Час · Сума · Оплата · Джерело (Telegram / телефоном) | Services · Pro · Time · Total · Payment · Source (Telegram / phone) |
| Історія | {visits} візитів · {no_shows} неявок · {late_cancels} пізніх скасувань | {visits} visits · {no_shows} no-shows · {late_cancels} late cancellations |
| Дії (майбутній) | Перенести · Скасувати | Reschedule · Cancel |
| Дії (почався/минув) | Прийшов · Не прийшов | Arrived · No-show |
| D-ADM-CANCEL | Скасувати запис {client} на {date} {time}? Клієнт отримає повідомлення{, передоплату буде повернено}. · `[Скасувати запис]` `[Залишити]` | Cancel {client}'s booking on {date} {time}? The client will be notified{ and the deposit refunded}. |
| T-NOSHOW | Позначили неявку. У клієнта {n} неявок. | Marked as no-show. Client has {n} no-shows. |

Клієнт при скасуванні адміном отримує **MSG-CANCELLED-BY-SALON**: «На жаль, ваш запис на {date} о {time} скасовано салоном.{ Передоплату {prepay} повернемо.} Оберіть інший час — будемо раді вас бачити.» / «Unfortunately, the salon cancelled your booking on {date} at {time}.{ Your {prepay} deposit will be refunded.} Pick another time — we'd love to see you.» `[Обрати інший час]↗`.

### F-A3. Ручний запис (A-03)

Тап по вільній клітинці розкладу (майстер і час підставлені) або `[+]` → **S-ADM-NEW**:

| Поле / елемент | UA | EN |
|---|---|---|
| Клієнт | Пошук за ім'ям або телефоном · `[+ Новий клієнт]` | Search by name or phone · `[+ New client]` |
| Новий клієнт | Ім'я · Телефон | Name · Phone |
| Послуги / Майстер / Дата й час | як у клієнта, але адміну видно й зайнятий час (сірим) | |
| CTA | Створити запис на {time} | Create booking for {time} |
| Помилка перетину | Цей час перетинається із записом {client} ({time_range}). Оберіть інший. | This overlaps with {client}'s booking ({time_range}). Choose another time. |
| Помилка поза графіком | У {master} цей час не робочий. | {master} isn't working at this time. |
| T-CREATED | Запис створено | Booking created |

Перевищення лімітів клієнта (C-13) адміну дозволено. Клієнт із Telegram отримує MSG-BOOKED; без Telegram — нічого, запис позначено «телефоном».

### F-A4. Закрити час (A-04)

Довге натискання на вільний проміжок або «Ще → Графіки → Закрити час»: майстер, дата, з–до, причина (необов'язково). CTA «Закрити час» / «Block time». Якщо в проміжку є записи — «У цей час є {n} записів. Спочатку перенесіть або скасуйте їх.» / «There are {n} bookings in this period. Move or cancel them first.».

### F-A5. Послуги (A-05)

**S-ADM-SERVICES**: список за категоріями, `[+ Послуга]` / `[+ Service]`, перетягування для порядку. Форма: Категорія · Назва (UA) · Назва (EN) · Ціна · Тривалість (крок 15 хв) · Оплата: «Як у салоні / На місці / Передоплата / Повна» · Іконка · Видима для клієнтів (перемикач). CTA «Зберегти» / «Save». Приховати послугу з майбутніми записами можна — записи лишаються: «Послугу приховано. {n} майбутніх записів залишаються в силі.».

### F-A6. Майстри (A-06)

Форма: Фото · Ім'я · Посада · Послуги (мультивибір) · Порядок · Видимий. `[Запросити майстра]` → **MSG/T-INVITE**: «Надішліть майстру це посилання. Після переходу він бачитиме свій розклад.» `{link}` `[Скопіювати]` / «Send this link to the pro. Once opened, they'll see their schedule.». Посилання одноразове, діє 7 днів.

Майстер переходить за `inv_m_{token}` → бот: «Вітаємо, {master}! Тепер ви бачите свій розклад у {salon_name} і отримуватимете сповіщення про записи.» / «Welcome, {master}! You can now see your schedule at {salon_name} and will get booking notifications.» `[Мій розклад]↗`. Прострочене/використане посилання: «Посилання вже не дійсне. Попросіть адміністратора надіслати нове.» / «This link is no longer valid. Ask the manager for a new one.».

### F-A7. Графіки (A-07)

**S-ADM-HOURS** для майстра: дні тижня з годинами (або «Вихідний» / «Day off»), перерви (`[+ Перерва]`), винятки за датами (`[+ Вихідний або відпустка]`). Зміна графіка, що зачіпає майбутні записи, блокується з поясненням: «Зміна зачіпає {n} записів. Перенесіть їх або скористайтеся сценарієм “Майстер не може працювати”.» з кнопкою переходу в F-A8.

### F-A8. Майстер захворів (A-07)

1. Картка майстра → `[Майстер не може працювати]` / `[Pro unavailable]`.
2. Період: дата з–по (за замовчуванням сьогодні–сьогодні). Причина: «Захворів / Особисті обставини / Інше» — не показується клієнтам.
3. **S-ADM-AFFECTED**: «Зачеплено записів: {n}» і список. Для кожного — вибір:
   - «Передати {other_master}» (показуються лише вільні в цей час і з потрібними послугами);
   - «Скасувати з вибаченням».
   Кнопки масової дії: «Усім — передати, де можливо» · «Усім — скасувати».
4. CTA «Застосувати й повідомити клієнтів» / «Apply and notify clients».
5. Клієнтам:
   - передано: **MSG-MASTER-CHANGED** — «Невелика зміна: {old_master} не зможе прийняти вас, тож {date} о {time} вас прийме {new_master}. Усе інше без змін.» / «A small change: {old_master} can't make it, so {new_master} will see you on {date} at {time}. Everything else stays the same.» `[Підходить]` `[Обрати інший час]↗` `[Скасувати]` (скасування без втрати передоплати незалежно від дедлайну);
   - скасовано: **MSG-MASTER-SICK** — текст із `03-brand.md` + `[Обрати інший час]↗`; передоплата повертається автоматично.
6. Період стає винятком у графіку, слоти майстра зникають.

### F-A9. Сповіщення адміну (A-08)

Кожне має `[Відкрити]↗` (deep link `bk_{id}`). У демо перед текстом рядок _Демо: так отримає адміністратор._ / _Demo: this is what the admin receives._

| ID | UA | EN |
|---|---|---|
| MSG-ADM-NEW | 🆕 Новий запис<br>{client} · {phone}<br>{services}<br>{master} · {date} · {time_range}<br>{payment_line} | 🆕 New booking<br>… |
| MSG-ADM-PENDING | 🕓 Запис чекає підтвердження<br>(те саме) · `[✅ Підтвердити]` `[Відхилити]` | 🕓 Booking awaiting approval · `[✅ Approve]` `[Decline]` |
| MSG-ADM-CANCEL | ❌ Скасування: {client}, {date} {time}, {master}{ · пізнє}{ · повернено {prepay}} | ❌ Cancelled: … { · late}{ · {prepay} refunded} |
| MSG-ADM-RESCH | 🔄 Перенесення: {client}, {old_date} {old_time} → {new_date} {new_time} | 🔄 Rescheduled: … |
| MSG-ADM-PAID | 💳 Оплата {amount}: {client}, {date} {time} | 💳 Payment {amount}: … |
| MSG-ADM-REFUND | ↩️ Повернення {amount}: {client} | ↩️ Refund {amount}: {client} |
| MSG-ADM-REVIEW-LOW | ⚠️ Відгук {stars}★ від {client} про {master}: «{comment}» | ⚠️ {stars}★ review from {client} about {master}: "{comment}" |
| MSG-ADM-SHEETS-FAIL | Не вдалося оновити Google Sheets. Спробуємо ще раз автоматично. Перевірте доступ до таблиці в налаштуваннях. | Couldn't update Google Sheets. We'll retry automatically. Check table access in settings. |

Відхилення pending-запису → клієнту: «На жаль, салон не зможе прийняти вас {date} о {time}. Оберіть інший час.» / «Unfortunately, the salon can't see you on {date} at {time}. Please choose another time.» `[Обрати інший час]↗`.

### F-A10. Статистика (A-09)

**S-ADM-STATS**: період «Тиждень · Місяць · Свій» / «Week · Month · Custom». Картки з дельтою до попереднього періоду («+12% до минулого тижня» / «+12% vs last week»): Записи · Дохід · Середній чек · Скасування · Неявки · Рейтинг. Далі: графік записів по днях, «Топ послуг», «Завантаженість майстрів» (у %). Порожній період: «За цей період записів не було.» / «No bookings in this period.».

### F-A11. Google Sheets (A-10)

«Ще → Google Sheets»: крок 1 «Створіть таблицю й надайте доступ редактора для {service_email}» `[Скопіювати адресу]`; крок 2 «Вставте посилання на таблицю»; `[Перевірити й підключити]` → «Підключено. Нові й змінені записи з'являтимуться за хвилину.» / помилка «Немає доступу до таблиці. Перевірте, чи надали доступ редактора для {service_email}.». Колонки: ID · Створено · Дата · Час · Клієнт · Телефон · Послуги · Майстер · Сума · Оплачено · Статус · Джерело.

### F-A12. Налаштування (A-11) і клієнти (A-12)

Налаштування — групи: «Салон» (назва, опис, адреса, координати, телефон, Instagram, часовий пояс, мова), «Запис» (крок слотів, буфер, горизонт, мінімальний час до запису, ручне підтвердження), «Скасування» (дедлайн N год), «Оплата» (режим, сума або %), «Захист від неявок» (ліміт майбутніх записів, поріг для передоплати), «Адміни» (`[Запросити адміна]`), «Ніша» (лише demo). Кожна зміна зберігається одразу з тостом «Збережено» / «Saved».

Клієнти: пошук, картка (контакт, записи, витрачено, лічильники, відгуки), дії «Заблокувати» / «Розблокувати» / «Скинути лічильник» з підтвердженням: «Заблокувати {client}? Він не зможе записуватися онлайн.» / «Block {client}? They won't be able to book online.».

## 4. Майстер (M-01, M-02)

Головний екран майстра — **S-MASTER-DAY**: «Мій день» / «My day», перемикач День/Тиждень, картки записів (час, клієнт, послуги, `[Подзвонити]`), дії «Прийшов / Не прийшов» після початку. Порожньо: «Сьогодні записів немає.» / «No bookings today.».

| ID | UA | EN |
|---|---|---|
| MSG-M-NEW | 🆕 До вас записалися: {client}, {services}, {date} · {time_range} | 🆕 New booking: {client}, {services}, {date} · {time_range} |
| MSG-M-CANCEL | ❌ Скасовано: {client}, {date} {time} | ❌ Cancelled: {client}, {date} {time} |
| MSG-M-RESCH | 🔄 Перенесено: {client}, {old_date} {old_time} → {new_date} {new_time} | 🔄 Moved: … |
| MSG-M-DIGEST (20:00) | 📋 Завтра, {date}: {n} записів<br>{time} — {client}, {services_short}<br>… | 📋 Tomorrow, {date}: {n} bookings<br>… |
| MSG-M-DIGEST-EMPTY | Завтра записів немає. Гарного вечора! | No bookings tomorrow. Have a nice evening! |

## 5. Демо-режим (D-01…D-06)

### F-D1. Створення пісочниці

Перше відкриття бота → сервер створює салон пресету «Салон краси» з демо-даними (≤ 2 с), користувач = клієнт, адмін і майстер «Оксана» цього салону. Поки створюється — скелетон S-HOME.

### F-D2. Перемикач ролей і ніші

Угорі кожного екрана в demo — капсула «Ви: Клієнт ▾» / «You: Client ▾» → аркуш:

| Елемент | UA | EN |
|---|---|---|
| Заголовок | Подивитися як | View as |
| Ролі | Клієнт — записується · Адміністратор — керує салоном · Майстер — бачить свій розклад | Client — books · Admin — runs the salon · Pro — sees their schedule |
| Ніша | Салон краси · Барбершоп · СТО · Косметологія | Beauty salon · Barbershop · Car service · Cosmetology |
| Під нішами | Зміна ніші замінить демо-дані: послуги, майстрів і записи. | Switching niche replaces demo data: services, pros and bookings. |
| T-NICHE | Готово: тепер це {salon_name} | Done: this is now {salon_name} |

### F-D3. Скидання

- Щодня о 04:00 за Києвом — тихо, без повідомлень.
- Вручну: «Ще → Скинути демо» → **D-RESET**: «Повернути демо-дані до початкового стану? Ваші записи й зміни зникнуть.» `[Скинути]` `[Скасувати]` / «Reset demo data? Your bookings and changes will be removed.» `[Reset]` `[Cancel]` → T «Демо-дані оновлено» / «Demo data refreshed».
- Якщо клієнт відкрив екран запису, який уже скинуто: «Цей запис був у демо до оновлення даних. Створіть новий — це швидко.» / «This booking existed before the demo was refreshed. Make a new one — it's quick.».

### F-D4. Контакт розробника (D-05)

**MSG-DEV** і екран «Профіль → Хочу такого бота»:

| | UA | EN |
|---|---|---|
| text | Хочете такого бота для свого бізнесу? Налаштую під вас за кілька днів: ваші послуги, майстри, оплата й нагадування. Код і дані — ваші, без абонплати. | Want a bot like this for your business? I'll set it up in a few days: your services, pros, payments and reminders. You own the code and data — no subscription. |
| кнопки | `[Написати в Telegram]🔗` `[Freelancehunt]🔗` + інші з `CONTACT_LINKS` | `[Message on Telegram]` `[Freelancehunt]` … |

### F-D5. Сповіщення в демо

Усі адмінські й майстерські повідомлення приходять відвідувачу з рядком-позначкою (F-A9). Нагадування в демо приходять за реальним розкладом; щоб показати їх одразу, в S-ADM-BOOKING (лише demo) є кнопка «Надіслати нагадування зараз» / «Send reminder now».

## 6. Граничні випадки

| # | Випадок | Що бачить клієнт | Що бачить адмін | Що робить система |
|---|---|---|---|---|
| E1 | **Слот зайняли, поки клієнт обирав** | На S-CONFIRM: «Цей час щойно зайняли. Ось найближчі вільні:» + 3 слоти того ж майстра (або будь-якого, якщо «будь-який») + «Інша дата» | Нічого | Запис створюється в одній транзакції з перевіркою перетину; другий запит отримує `409 SLOT_TAKEN` і список альтернатив |
| E2 | **Майстер захворів** | MSG-MASTER-CHANGED або MSG-MASTER-SICK (F-A8) | S-ADM-AFFECTED | Масова операція; повернення передоплат; виняток у графіку |
| E3 | **Клієнт не прийшов** | Нічого. Якщо лічильник досяг порогу, наступний запис — з T-PREPAY-REQUIRED | `[Не прийшов]` → T-NOSHOW | `no_show`, лічильник +1, передоплата не повертається, відгук не запитується |
| E4 | **Оплата не пройшла** | MSG-PAY-FAIL, слот утримується до кінця 15 хв | Нічого (лише при успіху — MSG-ADM-PAID) | Статус платежу `failed`, можна створити новий рахунок для того ж запису |
| E5 | **Оплата прийшла після 15 хв** | Якщо слот ще вільний — запис підтверджено (MSG-BOOKED). Якщо зайнятий — «Оплата надійшла, але час уже зайняли. Гроші повертаємо автоматично. Оберіть інший час.» / «Your payment arrived, but the slot was taken. We're refunding you automatically. Please choose another time.» | MSG-ADM-PAID або MSG-ADM-REFUND | Ідемпотентна обробка вебхука; автоповернення |
| E6 | **Клієнт в іншому часовому поясі** | Плашка на S-TIME, усі повідомлення з часом салону і назвою міста: «14:30 (за Києвом)» / «2:30 PM (Kyiv time)» | Нічого | Слоти рахуються в TZ салону; TZ пристрою береться з браузера Mini App лише для плашки |
| E7 | Подвійне натискання CTA | Один запис | Одне сповіщення | Ключ ідемпотентності на запит створення |
| E8 | Клієнт закрив Mini App посеред запису | Після повернення — Головна з карткою «Продовжити запис», тап веде на той самий крок із вибраним (якщо ≤ 30 хв і вибрано хоч одну послугу) | — | Чернетка в `localStorage`/`CloudStorage` |
| E9 | Ціна змінилась під час запису | На S-CONFIRM — нова ціна й T «Ціну оновлено: {price}» / «Price updated: {price}» | — | Ціна фіксується в записі на момент створення |
| E10 | Послугу приховали / майстра видалили з майбутніми записами | Записи лишаються в силі | Попередження перед дією: «{n} майбутніх записів залишаться. Перенесіть їх, якщо потрібно.» | Soft-delete |
| E11 | Клієнт заблокував бота | — | У картці клієнта: «Не отримує повідомлень (бот заблоковано)» / «Not receiving messages (bot blocked)» | Telegram 403 → прапорець `bot_blocked`, нагадування не повторюються |
| E12 | Запис менш ніж за 24 год | MSG-R24 не приходить, MSG-R2 приходить | — | Прапорець `r24` ставиться одразу |
| E13 | Запис менш ніж за 2 год | Жодного нагадування | — | Обидва прапорці одразу |
| E14 | Перенесення після нагадувань | Нові нагадування для нового часу | — | Прапорці скидаються |
| E15 | Перехід на літній/зимовий час | Слоти коректні, без «зниклої» чи подвійної години | — | Розрахунок у TZ салону через бібліотеку з базою tz; тест |
| E16 | Застарілий initData (Mini App відкрито > 24 год) | «Сесія застаріла. Закрийте й відкрийте застосунок ще раз.» / «Session expired. Close and reopen the app.» | — | `401 INIT_DATA_EXPIRED` |
| E17 | Немає мережі | T «Не вдалося з'єднатися. Перевірте інтернет і спробуйте ще раз.» + `[Спробувати ще раз]`; оптимістична зміна відкочується | — | — |
| E18 | Сервер недоступний / невідома помилка | «Щось пішло не так з нашого боку. Спробуйте за хвилину.» / «Something went wrong on our side. Please try again in a minute.» | — | Помилка логується з request ID |
| E19 | Клієнт пише боту довільний текст (не коментар до відгуку) | «Я поки вмію лише записувати 🙂 Натисніть кнопку нижче або напишіть салону.» / «I can only handle bookings for now 🙂 Tap the button below or message the salon.» `[📅 Записатися]↗` | — | — |
| E20 | Адмін змінює графік із записами | — | Блок із поясненням (F-A7) | — |
| E21 | Два адміни редагують одне й те саме | — | Другий бачить «Дані змінилися, оновили екран.» / «Data changed, screen refreshed.» | Версія запису (optimistic locking) |
| E22 | Ліміт cron/нагадування запізнилося | Нагадування за 24 год приходить не пізніше ніж через 5 хв після цільового часу; за 2 год — теж | — | Вікно вибірки «due ≤ now», ідемпотентні прапорці |
