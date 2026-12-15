// One booking → one spreadsheet row (A-10). Pure. Column order = SHEET_COLUMNS, captions in src/texts (sheet.col.*).
// The id must stay first (rows are found by it); then what is read most, so that it fits a phone screen.
import type { BookingSource, BookingStatus, Lang } from "../../shared/types";
import { t } from "../texts/i18n";
import { minutesToHm, utcToLocal } from "./time";

export const SHEET_COLUMNS = ["id", "date", "time", "client", "services", "master", "status", "total", "paid", "phone", "source", "created"] as const;

export interface SheetBooking {
  id: string;
  createdAt: number;
  startAt: number;
  clientId: string;
  clientName: string;
  clientPhone: string | null;
  services: string[];
  masterName: string;
  totalMinor: number;
  paidMinor: number;
  status: BookingStatus;
  source: BookingSource;
}

export type SheetCell = string | number;

/** The demo spreadsheet is one for everybody, so it speaks one language. */
export const sheetLang = (tenant: { mode: "demo" | "production"; defaultLang: Lang }): Lang => (tenant.mode === "demo" ? "uk" : tenant.defaultLang);

export function sheetHeader(lang: Lang): string[] {
  return SHEET_COLUMNS.map((c) => t(lang, `sheet.col.${c}`));
}

/** Names and phones are hidden when `anonymous` (the demo spreadsheet is open to everyone). */
export function sheetRow(b: SheetBooking, tz: string, lang: Lang, anonymous: boolean): SheetCell[] {
  const created = utcToLocal(b.createdAt, tz);
  const start = utcToLocal(b.startAt, tz);
  return [
    b.id,
    start.date,
    minutesToHm(start.minute),
    anonymous ? t(lang, "sheet.anonymous", { n: clientNumber(b.clientId) }) : b.clientName,
    b.services.join(", "),
    b.masterName,
    t(lang, `sheet.status.${b.status}`),
    b.totalMinor / 100,
    b.paidMinor / 100,
    anonymous ? maskPhone(b.clientPhone) : (b.clientPhone ?? ""),
    t(lang, `sheet.source.${b.source}`),
    `${created.date} ${minutesToHm(created.minute)}`,
  ];
}

/** A stable 4-digit number of a client («Клієнт #4821»): says nothing about the person. */
export function clientNumber(clientId: string): number {
  let h = 2166136261;
  for (let i = 0; i < clientId.length; i++) h = Math.imul(h ^ clientId.charCodeAt(i), 16777619) >>> 0;
  return 1000 + (h % 9000);
}

/** Only the fact that there is a phone (and that it is Ukrainian) stays visible. */
export function maskPhone(phone: string | null): string {
  if (!phone) return "";
  return phone.startsWith("+380") ? "+380 ** *** ** **" : "+** *** *** ***";
}

/** Spreadsheet id from its link (or the bare id); null = not a Google Sheets link. */
export function spreadsheetId(link: string): string | null {
  const v = link.trim();
  const m = /^(?:https?:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,100})(?:[/?#]|$)/i.exec(v) ?? /^([\w-]{30,100})$/.exec(v);
  return m?.[1] ?? null;
}

export function spreadsheetUrl(id: string): string {
  return `https://docs.google.com/spreadsheets/d/${id}/edit`;
}
