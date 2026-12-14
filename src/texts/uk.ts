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
  "msg.dev.telegram": "Написати в Telegram",

  // Commands without their own flow (docs/04-flows.md §1, added in stage 4)
  "msg.book.text": "Оберіть послугу та вільний час — це займе пів хвилини.",
  "msg.my.text": "Ваші записи — у застосунку. Перенести чи скасувати можна в один тап.",
  "msg.help.text": "Я записую до <b>{salon_name}</b>.\n/book — записатися\n/my — мої записи\n/lang — змінити мову\nПитання до салону — у «Про салон».",
  "msg.admin.text": "Ваш демо-салон: розклад, послуги, статистика. Змінюйте сміливо — ці дані бачите лише ви.",
  "msg.contact-ok.text": "Дякуємо, телефон збережено.",

  // E19: any other text
  "msg.e19.text": "Я поки вмію лише записувати 🙂 Натисніть кнопку нижче або напишіть салону.",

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
