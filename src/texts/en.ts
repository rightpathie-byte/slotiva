// Bot texts, English. Same keys as uk.ts (docs/04-flows.md).
import type { TextKey } from "./uk";

export const en: Record<TextKey, string> = {
  "msg.start.text": "Hi, {first_name}! I'm the booking bot for <b>{salon_name}</b>. Pick a service and a free time — it takes half a minute.",
  "msg.start.demo": "<i>This is a Slotiva demo: make a booking, then open your salon's admin panel.</i>",
  "msg.start.book": "📅 Book now",

  "cmd.start": "Main menu",
  "cmd.book": "Book now",
  "cmd.my": "My bookings",
  "cmd.lang": "Language",
  "cmd.help": "Help",
  "cmd.admin": "Admin panel (demo)",
  "menu.button": "Book",
};
