// "Add to calendar" (.ics, RFC 5545) and its signed link. The link works without initData (it is opened by the
// phone's browser / calendar), so access is proven by HMAC-SHA256 of the booking id with LINK_SECRET (08-quality §3.1).
import { hmacSha256, safeEqual, toHex } from "./crypto";

/** 128 bits of the HMAC (32 hex chars) — enough against guessing, short enough for a URL. */
const TOKEN_HEX = 32;

export async function icsToken(secret: string, bookingId: string): Promise<string> {
  return toHex(await hmacSha256(secret, `ics:${bookingId}`)).slice(0, TOKEN_HEX);
}

export async function verifyIcsToken(secret: string, bookingId: string, token: string): Promise<boolean> {
  return safeEqual(await icsToken(secret, bookingId), token.toLowerCase());
}

export interface IcsEvent {
  uid: string;
  startAt: number;
  endAt: number;
  /** Moment the file is made (DTSTAMP). */
  stamp: number;
  summary: string;
  location?: string | null;
  description?: string | null;
  url?: string | null;
}

function utcStamp(ms: number): string {
  // 2026-12-15T08:00:00.000Z → 20261215T080000Z
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** TEXT value escaping (RFC 5545 §3.3.11). */
export function escapeIcsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds a content line to ≤ 75 octets (UTF-8), continuation lines start with a space (§3.1). */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const len = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines lose one octet to the leading space
    if (curLen + len > limit) {
      parts.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += len;
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

function eventLines(e: IcsEvent): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${e.uid}@slotiva`,
    `DTSTAMP:${utcStamp(e.stamp)}`,
    `DTSTART:${utcStamp(e.startAt)}`,
    `DTEND:${utcStamp(e.endAt)}`,
    `SUMMARY:${escapeIcsText(e.summary)}`,
  ];
  if (e.location) lines.push(`LOCATION:${escapeIcsText(e.location)}`);
  if (e.description) lines.push(`DESCRIPTION:${escapeIcsText(e.description)}`);
  if (e.url) lines.push(`URL:${e.url}`);
  lines.push("END:VEVENT");
  return lines;
}

/** One file; a visit to several masters has an event for each. */
export function buildIcs(...events: readonly IcsEvent[]): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Slotiva//Booking//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...events.flatMap(eventLines), "END:VCALENDAR"];
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
