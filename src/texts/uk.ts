// Bot texts, Ukrainian. Keys and wording: docs/04-flows.md (MSG-START.text → "msg.start.text").
// HTML parse mode: **bold** in the doc → <b>, _italic_ → <i>.

export const uk = {
  "msg.start.text": "Привіт, {first_name}! Я бот запису <b>{salon_name}</b>. Оберіть послугу та вільний час — це займе пів хвилини.",
  "msg.start.demo": "<i>Це демо Slotiva: спробуйте записатися, а потім відкрийте адмінку свого салону.</i>",
  "msg.start.book": "📅 Записатися",

  "cmd.start": "Головне меню",
  "cmd.book": "Записатися",
  "cmd.my": "Мої записи",
  "cmd.lang": "Мова",
  "cmd.help": "Допомога",
  "cmd.admin": "Адмінка (демо)",
  "menu.button": "Записатися",
} as const;

export type TextKey = keyof typeof uk;
