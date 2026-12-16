// Word tables for dates and hours (docs/04-flows.md §0 "Формати"), used by src/core/format.ts.
import type { Lang } from "../../shared/types";

export const WEEKDAY_SHORT: Record<Lang, readonly string[]> = {
  uk: ["пн", "вт", "ср", "чт", "пт", "сб", "нд"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

export const WEEKDAY_CAP: Record<Lang, readonly string[]> = {
  uk: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

export const MONTH_SHORT: Record<Lang, readonly string[]> = {
  uk: ["січ", "лют", "бер", "квіт", "трав", "черв", "лип", "серп", "вер", "жовт", "лист", "груд"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** After a day number: «22 грудня» / «December 22». */
export const MONTH_FULL: Record<Lang, readonly string[]> = {
  uk: ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** Appended to a day label in {hours_summary}: «Нд — вихідний» / «Sun closed». */
export const CLOSED: Record<Lang, string> = { uk: " — вихідний", en: " closed" };

/** Currency after a price: «450 грн» / «450 UAH». */
export const CURRENCY: Record<Lang, string> = { uk: "грн", en: "UAH" };
