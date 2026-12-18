import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatDateFull, formatDateShort, formatTime, hoursSummary } from "../src/core/format";
import { en } from "../src/texts/en";
import { uk } from "../src/texts/uk";
import { en as webEn } from "../webapp/src/texts/en";
import { uk as webUk } from "../webapp/src/texts/uk";
import { kyiv } from "./helpers/api";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const sets = [
  { name: "bot", uk: uk as Record<string, string>, en: en as Record<string, string> },
  { name: "Mini App", uk: webUk as Record<string, string>, en: webEn as Record<string, string> },
];

describe("texts", () => {
  for (const set of sets) {
    it(`TX-01: every ${set.name} key exists in uk and en, none empty`, () => {
      expect(Object.keys(set.en).sort()).toEqual(Object.keys(set.uk).sort());
      for (const [key, value] of [...Object.entries(set.uk), ...Object.entries(set.en)]) expect(value.trim(), key).not.toBe("");
    });

    it(`TX-02: ${set.name} placeholders are the same in uk and en`, () => {
      for (const key of Object.keys(set.uk)) expect(placeholders(set.en[key] ?? ""), key).toEqual(placeholders(set.uk[key] ?? ""));
    });
  }

  it("bot messages are word for word from docs (msg.* → 04-flows.md, bot.* → 03-brand.md)", () => {
    const flows = readFileSync("docs/04-flows.md", "utf8");
    const brand = readFileSync("docs/03-brand.md", "utf8");
    const toDoc = (line: string) => line.replace(/<\/?b>/g, "**").replace(/<\/?i>/g, "_");
    for (const dict of [uk, en] as Record<string, string>[]) {
      for (const [key, value] of Object.entries(dict)) {
        const doc = key.startsWith("msg.") ? flows : key.startsWith("bot.") ? brand : null;
        if (!doc) continue;
        for (const line of value.split("\n")) expect(doc.includes(toDoc(line)), `${key}: «${line}»`).toBe(true);
      }
    }
  });

  it("TX-05: a name never stands where Ukrainian needs another case («У Оксана Коваль…»)", () => {
    // Fine: the start of a sentence or line, after punctuation, or after a word that keeps the name as it is.
    const fine = /(^|[.!?:,(«—·>\n]\s*|(клієнта|майстер|прийме)\s)$/i;
    // «Як вам візит до {master}?» waits for the author's decision (stage 13).
    const waiting = new Set(["msg.review.text"]);
    for (const set of sets) {
      for (const [key, value] of Object.entries(set.uk)) {
        if (waiting.has(key)) continue;
        for (const m of value.matchAll(/\{(client|master|new_master|old_master|other_master)\}/g)) expect(value.slice(0, m.index), `${key}: «${value}»`).toMatch(fine);
      }
    }
  });

  it("TX-06: «{n} записи» only in texts with plural forms", () => {
    const limited = new Set(["s.visit.days", "adm.b.visit"]); // {n} is 2 or 3 only
    for (const set of sets) {
      for (const [key, value] of Object.entries(set.uk)) if (!/\.(one|few|many)$/.test(key) && !limited.has(key)) expect(value, key).not.toMatch(/\{n\} (?!хв|год)[а-яіїєґ]{3,}/);
    }
  });

  it("no forbidden words (03-brand §4)", () => {
    const forbidden = /помилка сервера|невалідн|операці|користувач|шановн|lorem|\btest\b/i;
    for (const value of [...Object.values(uk), ...Object.values(en)]) expect(value).not.toMatch(forbidden);
  });
});

describe("TX-04: bot formats (04-flows §0)", () => {
  const tz = "Europe/Kyiv";
  const at = kyiv("2026-12-19", "14:30");

  it("date and time", () => {
    expect(formatDateShort(at, tz, "uk")).toBe("сб, 19 груд");
    expect(formatDateShort(at, tz, "en")).toBe("Sat, Dec 19");
    expect(formatDateFull(at, tz, "uk")).toBe("сб, 19 грудня");
    expect(formatDateFull(at, tz, "en")).toBe("Sat, December 19");
    expect(formatTime(at, tz, "uk")).toBe("14:30");
    expect(formatTime(at, tz, "en")).toBe("2:30 PM");
    expect(formatTime(kyiv("2026-12-19", "09:05"), tz, "uk")).toBe("9:05");
    expect(formatTime(kyiv("2026-12-19", "00:15"), tz, "en")).toBe("12:15 AM");
  });

  it("hours summary groups equal days, earliest start – latest end over masters", () => {
    const ranges = [
      ...[0, 1, 2, 3, 4].map((weekday) => ({ weekday, startMin: 9 * 60, endMin: 18 * 60 })),
      ...[0, 1, 2, 3, 4].map((weekday) => ({ weekday, startMin: 11 * 60, endMin: 20 * 60 })),
      { weekday: 5, startMin: 10 * 60, endMin: 18 * 60 },
    ];
    expect(hoursSummary(ranges, "uk")).toBe("Пн–Пт 9:00–20:00, Сб 10:00–18:00, Нд — вихідний");
    expect(hoursSummary(ranges, "en")).toBe("Mon–Fri 9 AM–8 PM, Sat 10 AM–6 PM, Sun closed");
    expect(hoursSummary([], "en")).toBe("Mon–Sun closed");
  });
});
