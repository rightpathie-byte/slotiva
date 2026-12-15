// Cosmetology clinic preset — Derma Lab (03-brand §3, §6). Prices: Kyiv market, 2026.
import { MON_FRI, on, plan } from "./plan";
import type { Preset } from "./types";

export const clinic: Preset = {
  id: "clinic",
  theme: "sage",
  name: "Derma Lab",
  short: "Derma Lab",
  tagline: { uk: "Косметологія і догляд", en: "Cosmetology and skin care" },
  description: {
    uk: "Клініка косметології біля Палацу спорту: консультації лікарів, чистки, пілінги, ін'єкційні процедури й масаж. Сертифіковані препарати, індивідуальний план догляду.",
    en: "A cosmetology clinic near the Palace of Sports: doctor consultations, facials, peels, injectables and massage. Certified products, a personal care plan.",
  },
  address: { uk: "вул. Антоновича, 68, Київ", en: "68 Antonovycha St, Kyiv" },
  lat: 50.4305,
  lng: 30.5143,
  cover: "/media/clinic/cover.webp",
  demoMasterKey: "iryna",
  categories: [
    { key: "consult", name: { uk: "Консультації", en: "Consultations" }, icon: "stethoscope" },
    { key: "face", name: { uk: "Догляд за обличчям", en: "Facial care" }, icon: "sparkles" },
    { key: "injections", name: { uk: "Ін'єкційні процедури", en: "Injectables" }, icon: "syringe" },
    { key: "massage", name: { uk: "Масаж", en: "Massage" }, icon: "hand-heart" },
  ],
  services: [
    { key: "consult-cosmetologist", category: "consult", name: { uk: "Консультація косметолога", en: "Cosmetologist consultation" }, priceUah: 600, durationMin: 30, icon: "stethoscope" },
    { key: "consult-derm", category: "consult", name: { uk: "Консультація дерматолога", en: "Dermatologist consultation" }, priceUah: 900, durationMin: 30, icon: "stethoscope" },
    { key: "us-cleansing", category: "face", name: { uk: "Ультразвукова чистка обличчя", en: "Ultrasonic facial cleansing" }, priceUah: 1200, durationMin: 60, icon: "sparkles" },
    { key: "combo-cleansing", category: "face", name: { uk: "Комбінована чистка обличчя", en: "Combined facial cleansing" }, priceUah: 1500, durationMin: 75, icon: "sparkles" },
    { key: "peel", category: "face", name: { uk: "Хімічний пілінг", en: "Chemical peel" }, priceUah: 1400, durationMin: 45, icon: "droplets" },
    { key: "microcurrent", category: "face", name: { uk: "Мікрострумова терапія", en: "Microcurrent therapy" }, priceUah: 1100, durationMin: 45, icon: "zap" },
    { key: "biorevitalization", category: "injections", name: { uk: "Біоревіталізація", en: "Biorevitalization" }, priceUah: 3800, durationMin: 45, paymentMode: "deposit", icon: "syringe" },
    { key: "botox", category: "injections", name: { uk: "Ботулінотерапія (одна зона)", en: "Botulinum therapy (one area)" }, priceUah: 3200, durationMin: 30, paymentMode: "deposit", icon: "syringe" },
    { key: "lip-filler", category: "injections", name: { uk: "Контурна пластика губ", en: "Lip filler" }, priceUah: 5500, durationMin: 60, paymentMode: "deposit", icon: "syringe" },
    { key: "back-massage", category: "massage", name: { uk: "Класичний масаж спини", en: "Classic back massage" }, priceUah: 800, durationMin: 45, icon: "hand-heart" },
    { key: "face-massage", category: "massage", name: { uk: "Масаж обличчя", en: "Facial massage" }, priceUah: 900, durationMin: 45, icon: "hand-heart" },
    { key: "lymph-massage", category: "massage", name: { uk: "Лімфодренажний масаж", en: "Lymphatic drainage massage" }, priceUah: 1300, durationMin: 60, icon: "hand-heart" },
  ],
  masters: [
    {
      key: "iryna",
      name: "Ірина",
      title: { uk: "Лікар-косметолог", en: "Cosmetology doctor" },
      services: ["consult-cosmetologist", "biorevitalization", "botox", "lip-filler", "peel"],
      hours: plan(on(MON_FRI, ["10:00", "19:00"])),
      breaks: on(MON_FRI, ["14:00", "15:00"]),
    },
    {
      key: "nataliia",
      name: "Наталія",
      title: { uk: "Дерматолог", en: "Dermatologist" },
      services: ["consult-derm", "peel", "consult-cosmetologist"],
      hours: plan(on([0, 2, 4], ["09:00", "17:00"]), on([5], ["10:00", "15:00"])),
      breaks: on([0, 2, 4], ["13:00", "13:30"]),
    },
    {
      key: "yuliia",
      name: "Юлія",
      title: { uk: "Масажист", en: "Massage therapist" },
      services: ["back-massage", "face-massage", "lymph-massage"],
      hours: plan(on([1, 2, 3, 4, 5], ["11:00", "20:00"])),
      breaks: on([1, 2, 3, 4, 5], ["15:00", "15:30"]),
    },
    {
      key: "kateryna",
      name: "Катерина",
      title: { uk: "Косметист", en: "Aesthetician" },
      services: ["us-cleansing", "combo-cleansing", "microcurrent", "face-massage", "peel"],
      hours: plan(on([0, 1, 2, 3], ["10:00", "19:00"]), on([5], ["10:00", "17:00"])),
      breaks: on([0, 1, 2, 3, 5], ["14:00", "14:30"]),
    },
  ],
};
