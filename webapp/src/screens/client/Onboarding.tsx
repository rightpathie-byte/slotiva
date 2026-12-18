// S-ONB-1…3 (C-01): illustration from theme tokens (no photo) 240 px, display title, callout text, dots,
// MainButton «Далі» / «Спробувати», «Пропустити» top right. Shown once (lib/onboarding).
import { BellRing, CalendarCheck, LayoutDashboard, Star, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useMe } from "../../api/queries";
import { MainButton } from "../../components/MainButton";
import { finishOnboarding } from "../../lib/onboarding";
import { useT, type TextKey } from "../../texts";

interface Slide {
  icon: LucideIcon;
  title: TextKey;
  text: TextKey;
}

function Illustration({ icon: Icon, index }: { icon: LucideIcon; index: number }) {
  return (
    <div className="relative mx-auto h-[240px] w-[240px]">
      <div className="absolute inset-6 rounded-full bg-tint" />
      <div className={`absolute h-24 w-24 rounded-[28px] bg-accent opacity-20 ${index === 1 ? "right-2 top-4" : "left-2 top-6"}`} />
      <div className={`absolute h-16 w-16 rounded-full bg-tint-strong ${index === 2 ? "bottom-6 left-6" : "bottom-4 right-6"}`} />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-28 w-28 items-center justify-center rounded-[32px] bg-surface text-accent">
          <Icon size={52} strokeWidth={1.75} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

export function Onboarding() {
  const t = useT();
  const me = useMe();
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  const demo = me.data?.mode === "demo"; // not known yet → nothing about the demo
  const slides: Slide[] = [
    { icon: CalendarCheck, title: "s.onb.1.title", text: "s.onb.1.text" },
    { icon: BellRing, title: "s.onb.2.title", text: "s.onb.2.text" },
    demo
      ? { icon: LayoutDashboard, title: "s.onb.3.title.demo", text: "s.onb.3.text.demo" }
      : { icon: Star, title: "s.onb.3.title.prod", text: "s.onb.3.text.prod" },
  ];
  const slide = slides[i] ?? slides[0]!;
  const last = i === slides.length - 1;

  return (
    <main className="pt-safe flex min-h-screen flex-col">
      <div className="flex justify-end px-2 pt-2">
        <button type="button" onClick={finishOnboarding} className="h-11 px-3 t-body font-semibold text-text-muted">
          {t("s.onb.skip")}
        </button>
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={i}
          initial={{ opacity: 0, x: 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -40 }}
          transition={{ duration: reduce ? 0.15 : 0.22, ease: [0.2, 0.8, 0.2, 1] }}
          className="flex flex-1 flex-col items-center gap-6 px-6 pt-6 text-center"
        >
          <Illustration icon={slide.icon} index={i} />
          <h1 className="t-display">{t(slide.title)}</h1>
          <p className="t-body max-w-[320px] text-text-muted">{t(slide.text)}</p>
        </motion.div>
      </AnimatePresence>
      <div className="flex justify-center gap-2 pb-6" aria-hidden="true">
        {slides.map((_, k) => (
          <span key={k} className={`h-2 rounded-full transition-all ${k === i ? "w-6 bg-accent" : "w-2 bg-tint-strong"}`} />
        ))}
      </div>
      <MainButton
        text={t(last ? "s.onb.try" : "s.onb.next")}
        onClick={() => {
          if (last) finishOnboarding();
          else setI(i + 1);
        }}
      />
    </main>
  );
}
