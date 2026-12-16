// The look of the bot's messages (04-flows §0 «Картка»): a bold title, the visit in a quote, a plain line under it.
// Everything passed in is ready HTML: texts from t() are escaped already, raw values go through escapeHtml.
import { formatDateFull, formatTime, formatTimeRange } from "../core/format";
import { localDate } from "../core/time";
import { escapeHtml, t, type Lang } from "../texts/i18n";

type Lines = readonly (string | null | undefined | false)[];

const join = (lines: Lines) => lines.filter(Boolean).join("\n");

export function card(title: string, quote: Lines, footer: Lines = []): string {
  const q = join(quote);
  return join([`<b>${title}</b>`, q && `<blockquote>${q}</blockquote>`, join(footer)]);
}

/** «вт, 22 грудня, 14:00–18:00»; without an end only the start. */
export function whenText(b: { startAt: number; endAt?: number }, tz: string, lang: Lang): string {
  const time = b.endAt === undefined ? formatTime(b.startAt, tz, lang) : formatTimeRange(b.startAt, b.endAt, tz, lang);
  return `${formatDateFull(b.startAt, tz, lang)}, ${time}`;
}

export interface VisitCard {
  startAt: number;
  endAt: number;
  services: string;
  /** Left out where the reader is the master or the title names them. */
  master?: string;
  address?: string | null;
}

/** The quote about a visit: when (bold), what, with whom, where. */
export function visitLines(v: VisitCard, tz: string, lang: Lang): (string | null)[] {
  return [
    `<b>${whenText(v, tz, lang)}</b>`,
    escapeHtml(v.services),
    v.master ? t(lang, "msg.card.master", { master: v.master }) : null,
    v.address ? escapeHtml(v.address) : null,
  ];
}

export interface VisitPart {
  startAt: number;
  endAt: number;
  services: string;
  master?: string;
}

/**
 * The quote about a visit to several masters. One day: the whole time in bold, then a line per master. Several days:
 * each with its own date. With one part it is the ordinary quote.
 */
export function partsLines(parts: readonly VisitPart[], address: string | null, tz: string, lang: Lang): (string | null)[] {
  const first = parts[0];
  if (!first) return [];
  if (parts.length === 1) return visitLines({ ...first, address }, tz, lang);
  const who = (p: VisitPart) => [escapeHtml(p.services), p.master && escapeHtml(p.master)].filter(Boolean).join(" · ");
  const oneDay = parts.every((p) => localDate(p.startAt, tz) === localDate(first.startAt, tz));
  const lines = oneDay
    ? [
        `<b>${whenText({ startAt: first.startAt, endAt: Math.max(...parts.map((p) => p.endAt)) }, tz, lang)}</b>`,
        ...parts.map((p) => `${formatTimeRange(p.startAt, p.endAt, tz, lang)} — ${who(p)}`),
      ]
    : parts.flatMap((p) => [`<b>${whenText(p, tz, lang)}</b>`, who(p)]);
  return [...lines, address ? escapeHtml(address) : null];
}

/** Demo: «так отримає адміністратор» goes under the message, so that the message itself looks as in a real salon. */
export function withMarker(text: string, marker: string | null): string {
  return marker ? `${text}\n\n${marker}` : text;
}
