// Word tables for Mini App dates (docs/04-flows.md §0). Short weekday/month names come from src/texts/formats.ts.
import type { Lang } from "../../../shared/types";

/** Month name as a heading: «Грудень» / «December». */
export const MONTH_TITLE: Record<Lang, readonly string[]> = {
  uk: ["Січень", "Лютий", "Березень", "Квітень", "Травень", "Червень", "Липень", "Серпень", "Вересень", "Жовтень", "Листопад", "Грудень"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** Month in a full date: «19 грудня» / «December 19». */
export const MONTH_GENITIVE: Record<Lang, readonly string[]> = {
  uk: ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};

/** Full weekday, Monday first: «п'ятниця» / «Friday». */
export const WEEKDAY_FULL: Record<Lang, readonly string[]> = {
  uk: ["понеділок", "вівторок", "середа", "четвер", "п'ятниця", "субота", "неділя"],
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
};

/** City of the salon's time zone for the S-TIME plaque: «Час указано за Києвом» / «Kyiv time». */
export const TZ_CITY: Record<string, Record<Lang, string>> = {
  "Europe/Kyiv": { uk: "Києвом", en: "Kyiv" },
  "Europe/Kiev": { uk: "Києвом", en: "Kyiv" },
  "Europe/Warsaw": { uk: "Варшавою", en: "Warsaw" },
  "Europe/Berlin": { uk: "Берліном", en: "Berlin" },
  "Europe/London": { uk: "Лондоном", en: "London" },
};

/** Time zones of the settings screen. */
export const TZ_NAME: Record<string, Record<Lang, string>> = {
  "Europe/Kyiv": { uk: "Київ", en: "Kyiv" },
  "Europe/Warsaw": { uk: "Варшава", en: "Warsaw" },
  "Europe/Berlin": { uk: "Берлін", en: "Berlin" },
  "Europe/London": { uk: "Лондон", en: "London" },
};
