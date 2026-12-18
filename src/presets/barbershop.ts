// Barbershop preset — Brytva Barbershop (03-brand §3, §6). Prices: Kyiv market, 2026.
import { on, plan } from "./plan";
import type { Preset } from "./types";

export const barbershop: Preset = {
  id: "barbershop",
  theme: "sand",
  name: "Brytva Barbershop",
  short: "Brytva",
  tagline: { uk: "Стрижки й борода", en: "Haircuts and beards" },
  description: {
    uk: "Барбершоп на Ярославовому Валу: чоловічі стрижки, борода, королівське гоління. Кава або чай, поки чекаєте, — за рахунок закладу.",
    en: "A barbershop on Yaroslaviv Val: men's haircuts, beard trims, royal shaves. Coffee or tea while you wait is on the house.",
  },
  address: { uk: "вул. Ярославів Вал, 22, Київ", en: "22 Yaroslaviv Val St, Kyiv" },
  lat: 50.4513,
  lng: 30.5104,
  cover: "/media/barbershop/cover.webp",
  demoMasterKey: "artem",
  categories: [
    { key: "haircuts", name: { uk: "Стрижки", en: "Haircuts" }, icon: "scissors" },
    { key: "beard", name: { uk: "Борода й гоління", en: "Beard and shave" }, icon: "brush" },
    { key: "combo", name: { uk: "Комплекси", en: "Combos" }, icon: "layers" },
    { key: "extras", name: { uk: "Додатково", en: "Extras" }, icon: "sparkles" },
  ],
  services: [
    { key: "haircut", category: "haircuts", name: { uk: "Чоловіча стрижка", en: "Men's haircut" }, priceUah: 600, durationMin: 60, icon: "scissors" },
    { key: "buzz-cut", category: "haircuts", name: { uk: "Стрижка машинкою", en: "Buzz cut" }, priceUah: 400, durationMin: 30, icon: "scissors" },
    { key: "long-hair", category: "haircuts", name: { uk: "Стрижка довгого волосся", en: "Long hair cut" }, priceUah: 750, durationMin: 75, icon: "scissors" },
    { key: "kids-cut", category: "haircuts", name: { uk: "Дитяча стрижка (до 12 років)", en: "Kids' haircut (under 12)" }, priceUah: 450, durationMin: 45, icon: "baby" },
    { key: "beard-trim", category: "beard", name: { uk: "Моделювання бороди", en: "Beard trim and shape" }, priceUah: 400, durationMin: 30, icon: "brush" },
    { key: "royal-shave", category: "beard", name: { uk: "Королівське гоління", en: "Royal shave" }, priceUah: 550, durationMin: 45, icon: "brush" },
    { key: "cut-beard", category: "combo", name: { uk: "Стрижка + борода", en: "Haircut and beard" }, priceUah: 900, durationMin: 90, icon: "layers" },
    { key: "father-son", category: "combo", name: { uk: "Батько + син", en: "Father and son" }, priceUah: 950, durationMin: 90, icon: "users" },
    { key: "grey-blending", category: "extras", name: { uk: "Камуфляж сивини", en: "Grey blending" }, priceUah: 350, durationMin: 30, icon: "palette" },
    { key: "black-mask", category: "extras", name: { uk: "Чорна маска для обличчя", en: "Black face mask" }, priceUah: 200, durationMin: 15, icon: "sparkles" },
    { key: "styling", category: "extras", name: { uk: "Укладка", en: "Styling" }, priceUah: 200, durationMin: 15, icon: "wind" },
  ],
  masters: [
    {
      key: "artem",
      name: "Артем",
      title: { uk: "Барбер", en: "Barber" },
      services: ["haircut", "buzz-cut", "long-hair", "beard-trim", "royal-shave", "cut-beard", "black-mask", "styling"],
      hours: plan(on([0, 1, 2, 3, 4], ["11:00", "21:00"]), on([5], ["10:00", "18:00"])),
      breaks: plan(on([0, 1, 2, 3, 4], ["15:00", "15:30"]), on([5], ["14:00", "14:30"])),
    },
    {
      key: "denys",
      name: "Денис",
      title: { uk: "Барбер", en: "Barber" },
      services: ["haircut", "buzz-cut", "kids-cut", "beard-trim", "cut-beard", "father-son", "black-mask", "styling"],
      hours: plan(on([1, 2, 3, 4, 5], ["10:00", "20:00"]), on([6], ["11:00", "17:00"])),
      breaks: on([1, 2, 3, 4, 5], ["14:00", "14:30"]),
    },
    {
      key: "maksym",
      name: "Максим",
      title: { uk: "Топ-барбер", en: "Senior barber" },
      services: ["haircut", "long-hair", "beard-trim", "royal-shave", "cut-beard", "grey-blending", "styling"],
      hours: on([0, 2, 4, 5], ["10:00", "21:00"]),
      breaks: on([0, 2, 4, 5], ["15:00", "16:00"]),
    },
    {
      key: "ihor",
      name: "Ігор",
      title: { uk: "Майстер класичних стрижок", en: "Classic cuts barber" },
      services: ["haircut", "buzz-cut", "kids-cut", "father-son", "royal-shave", "grey-blending"],
      hours: plan(on([0, 1, 2, 3], ["09:00", "18:00"]), on([6], ["10:00", "16:00"])),
      breaks: on([0, 1, 2, 3], ["13:00", "14:00"]),
    },
  ],
};
