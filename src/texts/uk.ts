// Bot texts, Ukrainian. Keys and wording: docs/04-flows.md (MSG-START.text → "msg.start.text",
// MSG-START-BACK → "msg.start-back.*", E19 → "msg.e19.text"); BotFather texts: docs/03-brand.md §2.
// HTML parse mode: **bold** in the doc → <b>, _italic_ → <i>.

export const uk = {
  // MSG-START (F-C1)
  "msg.start.text": "Привіт, {first_name}! Я бот запису <b>{salon_name}</b>. Оберіть послугу та вільний час — це займе пів хвилини.",
  "msg.start.demo": "<i>Це демо Slotiva: спробуйте записатися, а потім відкрийте адмінку свого салону.</i>",
  "msg.start.book": "📅 Записатися",
  "msg.start.my": "Мої записи",
  "msg.start.about": "ℹ️ Про салон",
  "msg.start.admin": "⚙️ Увійти як адмін (демо)",
  "msg.start.dev": "💬 Хочу такого бота",

  // MSG-START-BACK
  "msg.start-back.text": "З поверненням, {first_name}!",
  "msg.start-back.next": "Ваш найближчий запис: {date} о {time}, {service_short}.",

  // MSG-ABOUT
  "msg.about.text": "<b>{salon_name}</b>\n{salon_description}",
  "msg.about.address": "📍 {address}",
  "msg.about.hours": "🕐 {hours_summary}",
  "msg.about.directions": "📍 Маршрут",
  "msg.about.instagram": "Instagram",
  "msg.about.book": "📅 Записатися",

  // MSG-LANG (F-C7)
  "msg.lang.text": "Оберіть мову / Choose language",
  "msg.lang.uk": "🇺🇦 Українська",
  "msg.lang.en": "🇬🇧 English",
  "msg.lang.done": "Готово, тепер Українською.",

  // MSG-DEV (F-D4)
  "msg.dev.text": "Хочете такого бота для свого бізнесу? Налаштую під вас за кілька днів: ваші послуги, майстри, оплата й нагадування. Код і дані — ваші, без абонплати.",
  "msg.demo-busy.text": "Демо зараз перевантажене, спробуйте за годину.",
  "msg.dev.telegram": "Написати в Telegram",

  // Commands without their own flow (docs/04-flows.md §1, added in stage 4)
  "msg.book.text": "Оберіть послугу та вільний час — це займе пів хвилини.",
  "msg.my.text": "Ваші записи — у застосунку. Перенести чи скасувати можна в один тап.",
  "msg.help.text": "Я записую до <b>{salon_name}</b>.\n/book — записатися\n/my — мої записи\n/lang — змінити мову\nПитання до салону — у «Про салон».",
  "msg.admin.text": "Ваш демо-салон: розклад, послуги, статистика. Змінюйте сміливо — ці дані бачите лише ви.",
  "msg.contact-ok.text": "Дякуємо, телефон збережено.",


  // Notifications to the client (F-C2, F-C5, F-A2): MSG-BOOKED, MSG-RESCHEDULED, MSG-CANCELLED, by salon, declined
  "msg.booked.title": "✅ Ви записані в {salon_short}",
  "msg.booked.pay-onsite": "На місці <b>{price}</b>",
  "msg.booked.pay-deposit": "Сплачено <b>{prepay}</b>, на місці <b>{rest}</b>",
  "msg.booked.pay-full": "Оплачено повністю",
  "msg.card.master": "Майстер: {master}",
  "msg.card.moved": "Було: {when}",
  "msg.card.comment": "«{comment}»",
  "msg.rescheduled.title": "🔄 Перенесли ваш запис",
  "msg.cancelled.title": "Скасували запис",
  "msg.booked.my": "Мої записи",
  "msg.booked.directions": "📍 Маршрут",
  "msg.booked.calendar": "🗓 Додати в календар",
  "msg.cancelled.text": "Будемо раді бачити вас іншим разом.",
  "msg.cancelled.refund": "Передоплату <b>{prepay}</b> повернемо на картку протягом кількох хвилин.",
  "msg.cancelled.refund.part": "Передоплата була за весь візит. Частку цієї послуги, <b>{prepay}</b>, повернемо на картку протягом кількох хвилин; <b>{rest}</b> лишаються за інші послуги.",
  "msg.cancelled.again": "Записатися знову",
  "msg.salon-cancel.title": "На жаль, салон скасував ваш запис",
  "msg.salon-cancel.refund": "Передоплату <b>{prepay}</b> повернемо.",
  "msg.salon-cancel.again": "Оберіть інший час — будемо раді вас бачити.",
  "msg.master-changed.title": "Невелика зміна: вас прийме {new_master}",
  "msg.master-changed.text": "{old_master} не зможе прийняти вас. Усе інше без змін.",
  "msg.master-changed.ok": "Підходить",
  "msg.master-changed.cancel": "Скасувати",
  "msg.master-changed.thanks": "Дякуємо, чекаємо!",
  "msg.master-sick.title": "На жаль, {master} не зможе прийняти вас",
  "msg.master-sick.again": "Оберіть інший час або іншого майстра:",
  "msg.cancel-ask.text": "Скасувати запис на {date} о {time}?",
  "msg.cancel-ask.yes": "Скасувати запис",
  "msg.cancel-ask.no": "Залишити",
  "msg.cancel-ask.stale": "Запис уже змінено. Подивіться його в «Моїх записах».",
  "msg.declined.title": "На жаль, салон не зможе прийняти вас",
  "msg.declined.text": "Оберіть інший час.",
  "msg.unanswered.title": "На жаль, салон не встиг підтвердити ваш запис",
  "msg.other-time": "Обрати інший час",
  "msg.r24.title": "⏰ Завтра о {time} чекаємо вас у {salon_short}",
  "msg.r24.title.today": "⏰ Сьогодні о {time} чекаємо вас у {salon_short}",
  "msg.r24.title.date": "⏰ {date} о {time} чекаємо вас у {salon_short}",

  // Reminders (F-C4) and their buttons
  "msg.r24.text": "Усе в силі?",
  "msg.r24.confirm": "✅ Підтверджую",
  "msg.r2.title": "⏰ Через 2 години чекаємо вас у {salon_short}",
  "msg.reminder.reschedule": "Перенести",
  "msg.reminder.cancel": "Скасувати",
  "msg.reminder.thanks": "Дякуємо, чекаємо!",
  "msg.cancel-ask.refund": "Передоплату {prepay} повернемо на картку.",
  "msg.cancel-ask.late": "До візиту менше {N} год, тому передоплата {prepay} не повертається. Скасувати запис?",
  "msg.cancel-ask.late-free": "До візиту менше {N} год. Скасувати запис? Будь ласка, наступного разу скасовуйте раніше.",

  // Review (F-C6)
  "msg.review.text": "Як вам візит до {master}? Оцініть від 1 до 5 — це допоможе нам ставати кращими.",
  "msg.review.rate": "⭐ {n}",
  "msg.review.thanks": "Дякуємо! Якщо хочете, напишіть пару слів для {master} у відповідь.",
  "msg.review.sorry": "Шкода, що візит не був ідеальним. Розкажіть у відповідь, що сталося, — адміністратор прочитає особисто.",
  "msg.review.skip": "Пропустити",
  "msg.review.skipped": "Добре! Дякуємо за оцінку.",
  "msg.review.comment-ok": "Дякуємо, передали!",

  // The master's digest (§4)
  "msg.m.digest.one": "📋 Завтра, {date}: {n} запис",
  "msg.m.digest.few": "📋 Завтра, {date}: {n} записи",
  "msg.m.digest.many": "📋 Завтра, {date}: {n} записів",
  "msg.m.digest.line": "<b>{time}</b> — {client}, {services_short}",
  "msg.m.digest.empty": "Завтра записів немає. Гарного вечора!",

  // The developer's daily report (F-D6)
  "msg.report.title": "📊 Slotiva, {date}",
  "msg.report.sandboxes": "Нові пісочниці: {n}",
  "msg.report.bookings": "Записи: {n}",
  "msg.report.payments": "Оплати: {n} на {amount}",
  "msg.report.errors": "Помилки: {n}",
  "msg.report.d1": "D1: записано {written} з {written_max} ({written_pct}%), прочитано {read} з {read_max} ({read_pct}%)",
  "msg.report.d1-off": "D1: ліміти не підключено",
  "msg.report.d1-fail": "D1: аналітика Cloudflare не відповіла",
  "msg.pay-fail.title": "Оплата не пройшла",

  // Online payment (F-C3, E5)
  "msg.pay-fail.text": "Гроші не списано. Спробуйте ще раз або іншу картку. Час за вами ще {mm} хв.",
  "msg.pay-fail.retry": "💳 Спробувати ще раз",
  "msg.pay-fail.onsite": "Оплачу на місці",
  "msg.pay-expired.title": "Звільнили ваш час",
  "msg.pay-expired.text": "Ми не дочекалися оплати. Запишіться знову — це швидко.",
  "msg.pay-late.title": "Оплата надійшла, але час уже зайняли",
  "msg.pay-late.text": "Гроші повертаємо автоматично. Оберіть інший час.",
  // The bank: purpose of the payment; the page after it
  "pay.purpose.deposit": "Передоплата",
  "pay.purpose.full": "Оплата",
  "pay.return.title": "Перевіряємо оплату",
  "pay.return.text": "Поверніться в Telegram — там уже видно, чи все готово.",
  "pay.return.button": "Відкрити Telegram",

  // Notifications to admins (F-A9) and the master (§4)
  "msg.adm.demo": "<i>Демо: так отримає адміністратор.</i>",
  "msg.m.demo": "<i>Демо: так отримає майстер.</i>",
  "msg.m.demo.name": "<i>Демо: так отримає майстер {master}.</i>",
  "msg.adm.open": "Відкрити",
  "msg.adm.new": "🆕 Новий запис: {client}",
  "msg.adm.pending": "🕓 Запис чекає підтвердження: {client}",
  "msg.adm.approve": "✅ Підтвердити",
  "msg.adm.decline": "Відхилити",
  "msg.adm.cancel": "❌ Скасування: {client}",
  "msg.adm.cancel.late": "Пізнє скасування",
  "msg.adm.cancel.refund": "Повернено <b>{prepay}</b>",
  "msg.adm.unanswered": "⌛ Запис не підтвердили вчасно: {client}",
  "msg.adm.paid": "💳 Оплата {amount}",
  "msg.adm.refund": "↩️ Повернення {amount}",
  "msg.adm.refund-fail": "⚠️ Не вдалося автоматично повернути {amount}",
  "msg.adm.refund-fail.text": "Поверніть вручну в кабінеті monobank.",
  "msg.adm.pay-mismatch": "⚠️ Надійшла неочікувана сума {amount}",
  "msg.adm.pay-mismatch.text": "Запис не підтверджено. Перевірте оплату в кабінеті monobank.",
  "msg.adm.resch": "🔄 Перенесення: {client}",
  "msg.adm.review-low": "⚠️ Відгук {stars}★: {client}",
  "msg.m.new": "🆕 До вас записалися: {client}",
  "msg.m.cancel": "❌ Скасовано: {client}",
  "msg.m.resch": "🔄 Перенесено: {client}",
  // Invites (F-A6, A-12)
  "msg.invite-m.text": "Вітаємо, {master}! Тепер ви бачите свій розклад у {salon_name} і отримуватимете сповіщення про записи.",
  "msg.invite-m.button": "Мій розклад",
  "msg.invite-a.text": "Вітаємо! Тепер ви адміністратор {salon_name}: розклад, записи й сповіщення про них.",
  "msg.invite-a.button": "Адмінка",
  "msg.invite-bad.text": "Посилання вже не дійсне. Попросіть адміністратора надіслати нове.",
  // MSG-ADM-PENDING buttons: answers (F-A9)
  "msg.adm.approved": "Підтверджено",
  "msg.adm.declined": "Відхилено",
  "msg.adm.stale": "Запис уже змінено, відкрийте його в адмінці.",
  // E19: any other text
  "msg.e19.text": "Я поки вмію лише записувати 🙂 Натисніть кнопку нижче або напишіть салону.",

  // Google Sheets export (F-A11)
  "msg.adm.sheets-fail": "Не вдалося оновити Google Sheets. Спробуємо ще раз автоматично. Перевірте доступ до таблиці в налаштуваннях.",
  "sheet.col.id": "ID",
  "sheet.col.created": "Створено",
  "sheet.col.date": "Дата",
  "sheet.col.time": "Час",
  "sheet.col.client": "Клієнт",
  "sheet.col.phone": "Телефон",
  "sheet.col.services": "Послуги",
  "sheet.col.master": "Майстер",
  "sheet.col.total": "Сума, грн",
  "sheet.col.paid": "Оплачено, грн",
  "sheet.col.status": "Статус",
  "sheet.col.source": "Джерело",
  "sheet.status.pending_payment": "Очікує оплати",
  "sheet.status.pending_approval": "Очікує підтвердження",
  "sheet.status.confirmed": "Підтверджено",
  "sheet.status.completed": "Відбувся",
  "sheet.status.no_show": "Неявка",
  "sheet.status.cancelled_client": "Скасував клієнт",
  "sheet.status.cancelled_salon": "Скасував салон",
  "sheet.status.expired": "Не оплачено вчасно",
  "sheet.source.telegram": "Telegram",
  "sheet.source.phone": "Телефон",
  "sheet.anonymous": "Клієнт #{n}",
  "sheet.service": "Послуга",
  "sheet.master": "Майстер",

  // Commands (setMyCommands) and the menu button
  "cmd.start": "Головне меню",
  "cmd.book": "Записатися",
  "cmd.my": "Мої записи",
  "cmd.lang": "Мова",
  "cmd.help": "Допомога",
  "cmd.admin": "Адмінка (демо)",
  "menu.button": "Записатися",

  // BotFather texts (setMyName / setMyShortDescription / setMyDescription), docs/03-brand.md §2
  "bot.name": "Slotiva — онлайн-запис",
  "bot.about": "Запис до майстра за 30 секунд: вільний час, оплата, нагадування. Демо: спробуйте як клієнт і як адмін.",
  "bot.description":
    "Slotiva — бот онлайн-запису для салонів, барбершопів, СТО та клінік.\n• обирайте послугу, майстра й час у зручному календарі\n• оплачуйте передоплату онлайн\n• отримуйте нагадування й переносьте запис в один тап\nЦе демо: натисніть «Старт», запишіться як клієнт, а потім відкрийте адмінку свого салону.",
} as const;

export type TextKey = keyof typeof uk;
