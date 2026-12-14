// Bot texts, English. Same keys as uk.ts (docs/04-flows.md, docs/03-brand.md §2).
import type { TextKey } from "./uk";

export const en: Record<TextKey, string> = {
  "msg.start.text": "Hi, {first_name}! I'm the booking bot for <b>{salon_name}</b>. Pick a service and a free time — it takes half a minute.",
  "msg.start.demo": "<i>This is a Slotiva demo: make a booking, then open your salon's admin panel.</i>",
  "msg.start.book": "📅 Book now",
  "msg.start.my": "My bookings",
  "msg.start.about": "ℹ️ About",
  "msg.start.admin": "⚙️ Enter as admin (demo)",
  "msg.start.dev": "💬 I want this bot",

  "msg.start-back.text": "Welcome back, {first_name}!",
  "msg.start-back.next": "Your next booking: {date} at {time}, {service_short}.",

  "msg.about.text": "<b>{salon_name}</b>\n{salon_description}",
  "msg.about.address": "📍 {address}",
  "msg.about.hours": "🕐 {hours_summary}",
  "msg.about.directions": "📍 Directions",
  "msg.about.instagram": "Instagram",
  "msg.about.book": "📅 Book now",

  "msg.lang.text": "Оберіть мову / Choose language",
  "msg.lang.uk": "🇺🇦 Українська",
  "msg.lang.en": "🇬🇧 English",
  "msg.lang.done": "Done, switched to English.",

  "msg.dev.text": "Want a bot like this for your business? I'll set it up in a few days: your services, pros, payments and reminders. You own the code and data — no subscription.",
  "msg.dev.telegram": "Message on Telegram",

  "msg.book.text": "Pick a service and a free time — it takes half a minute.",
  "msg.my.text": "Your bookings are in the app. Reschedule or cancel in one tap.",
  "msg.help.text": "I book appointments at <b>{salon_name}</b>.\n/book — book now\n/my — my bookings\n/lang — change language\nQuestions for the salon — see \"About\".",
  "msg.admin.text": "Your demo salon: schedule, services, stats. Change anything — only you see this data.",
  "msg.contact-ok.text": "Thanks, your phone number is saved.",

  "msg.e19.text": "I can only handle bookings for now 🙂 Tap the button below or message the salon.",

  "cmd.start": "Main menu",
  "cmd.book": "Book now",
  "cmd.my": "My bookings",
  "cmd.lang": "Language",
  "cmd.help": "Help",
  "cmd.admin": "Admin panel (demo)",
  "menu.button": "Book",

  "bot.name": "Slotiva — online booking",
  "bot.about": "Book a pro in 30 seconds: free slots, payment, reminders. Demo: try it as a client and as an admin.",
  "bot.description":
    "Slotiva is an online booking bot for salons, barbershops, car services and clinics.\n• pick a service, a pro and a time in a clear calendar\n• pay a deposit online\n• get reminders and reschedule in one tap\nThis is a demo: press Start, book as a client, then open your own salon's admin panel.",
};
