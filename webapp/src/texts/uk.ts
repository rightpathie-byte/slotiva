// Mini App texts, Ukrainian. Stage 1 placeholder uses the BotFather Name/About from docs/03-brand.md §2.
export const uk = {
  "app.name": "Slotiva — онлайн-запис",
  "app.about": "Запис до майстра за 30 секунд: вільний час, оплата, нагадування. Демо: спробуйте як клієнт і як адмін.",
} as const;

export type TextKey = keyof typeof uk;
