import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRESETS } from "../shared/types";
import { computeSlots } from "../src/core/slots";
import { addDays, hm, localToUtc, weekday } from "../src/core/time";
import { getPreset, PRESET_LIST, presetCatalog } from "../src/presets";

describe("presets", () => {
  it("there is one preset per niche", () => {
    expect(PRESET_LIST.map((p) => p.id).sort()).toEqual([...PRESETS].sort());
  });

  for (const p of PRESET_LIST) {
    describe(p.name, () => {
      it("4 masters, 10–14 services in 3–4 categories", () => {
        expect(p.masters).toHaveLength(4);
        expect(p.services.length).toBeGreaterThanOrEqual(10);
        expect(p.services.length).toBeLessThanOrEqual(14);
        expect(p.categories.length).toBeGreaterThanOrEqual(3);
        expect(p.categories.length).toBeLessThanOrEqual(4);
      });

      it("uk/en texts are filled, keys are unique", () => {
        for (const t of [p.tagline, p.description, ...p.categories.map((c) => c.name), ...p.services.map((s) => s.name), ...p.masters.map((m) => m.title)]) {
          expect(t.uk.trim()).not.toBe("");
          expect(t.en.trim()).not.toBe("");
          expect(t.en).not.toMatch(/[а-яіїєґ]/i);
        }
        expect(new Set(p.services.map((s) => s.key)).size).toBe(p.services.length);
        expect(new Set(p.masters.map((m) => m.key)).size).toBe(p.masters.length);
        expect(new Set(p.categories.map((c) => c.key)).size).toBe(p.categories.length);
      });

      it("services: known category, positive price, duration a multiple of 15; every category used", () => {
        const cats = new Set(p.categories.map((c) => c.key));
        for (const s of p.services) {
          expect(cats.has(s.category)).toBe(true);
          expect(s.priceUah).toBeGreaterThan(0);
          expect(s.durationMin % 15).toBe(0);
          expect(s.durationMin).toBeGreaterThan(0);
        }
        for (const c of cats) expect(p.services.some((s) => s.category === c)).toBe(true);
      });

      it("every master does known services, every service has a master", () => {
        const keys = new Set(p.services.map((s) => s.key));
        for (const m of p.masters) for (const s of m.services) expect(keys.has(s)).toBe(true);
        for (const s of p.services) expect(p.masters.some((m) => m.services.includes(s.key))).toBe(true);
      });

      it("schedules: working days with breaks inside the hours, on the 15-min grid", () => {
        for (const m of p.masters) {
          const days = Object.entries(m.hours);
          expect(days.length).toBeGreaterThanOrEqual(4);
          expect(Object.keys(m.breaks).length).toBeGreaterThan(0);
          for (const [day, ranges] of days) {
            for (const [a, b] of ranges ?? []) {
              expect(hm(a) % 15).toBe(0);
              expect(hm(b)).toBeGreaterThan(hm(a));
            }
            for (const [a, b] of m.breaks[Number(day) as 0] ?? []) {
              expect(hm(a) % 15).toBe(0);
              expect(hm(b) % 15).toBe(0);
              expect((ranges ?? []).some(([s, e]) => hm(a) >= hm(s) && hm(b) <= hm(e))).toBe(true);
            }
          }
          for (const day of Object.keys(m.breaks)) expect(m.hours[Number(day) as 0]).toBeDefined();
        }
      });

      it("photos: /media/<preset>/<name>.webp, matching the files in assets/demo when they are present", () => {
        expect(p.cover).toBe(`/media/${p.id}/cover.webp`);
        const cat = presetCatalog(p.id, "t1");
        const dir = join(__dirname, "../assets/demo", p.id);
        for (const m of cat.masters) {
          const key = m.photo!.match(/^\/media\/([a-z]+)\/([a-z]+)\.webp$/);
          expect(key?.[1]).toBe(p.id);
          // assets/ is not in the repository (CLAUDE.md): checked only on the author's machine.
          if (existsSync(dir)) expect(existsSync(join(dir, `${key![2]}.jpeg`))).toBe(true);
        }
      });

      it("every master has bookable slots on each working day of a week", () => {
        const cat = presetCatalog(p.id, "t1");
        const monday = "2027-01-04";
        for (const m of cat.masters) {
          const shortest = Math.min(...cat.services.filter((s) => m.serviceIds.includes(s.id)).map((s) => s.durationMin));
          for (let i = 0; i < 7; i++) {
            const date = addDays(monday, i);
            const hours = cat.hours.filter((h) => h.masterId === m.id && h.weekday === weekday(date));
            if (hours.length === 0) continue;
            const slots = computeSlots({
              date,
              tz: "Europe/Kyiv",
              now: localToUtc("2027-01-01", 0, "Europe/Kyiv"),
              durationMin: shortest,
              rules: { stepMin: 15, bufferMin: 0, minLeadMin: 60, horizonDays: 30 },
              masters: [
                {
                  id: m.id,
                  hours,
                  breaks: cat.breaks.filter((b) => b.masterId === m.id && b.weekday === weekday(date)),
                  timeOff: [],
                  busy: [],
                  bookingsToday: 0,
                  sort: 0,
                },
              ],
            });
            expect(slots.length).toBeGreaterThan(0);
          }
        }
      });
    });
  }

  it("presetCatalog: deterministic ids scoped to the tenant, prices in kopiyky", () => {
    const a = presetCatalog("salon", "tA");
    expect(presetCatalog("salon", "tA")).toEqual(a);
    expect(a.masters[0]!.id).toBe("tA:m:oksana");
    expect(presetCatalog("salon", "tB").masters[0]!.id).toBe("tB:m:oksana");
    expect(a.services.find((s) => s.id === "tA:svc:manicure-classic")!.priceMinor).toBe(45000);
    expect(getPreset("salon").demoMasterKey).toBe("oksana");
  });
});
