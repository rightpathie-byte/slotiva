// What S-CONFIRM has in common for one master and for several: the price, the deadline line, the answers to errors.
import { MapPin } from "lucide-react";
import { useEffect, useRef } from "react";
import type { BookingDto, MeDto, SalonDto, ServiceDto } from "../../../../shared/types";
import { prepayAmount, resolvePaymentMode } from "../../../../src/core/pricing";
import { ApiError } from "../../api/client";
import { errorToast } from "../../api/mutations";
import { keys, queryClient } from "../../api/queries";
import { Card } from "../../components/Card";
import { IconTile } from "../../components/IconTile";
import { InfoRow } from "../../components/InfoRow";
import { toast } from "../../components/Toast";
import { priceChanged } from "../../lib/booking";
import { dateShort, price, time } from "../../lib/format";
import { haptic } from "../../lib/telegram";
import { groupVisits } from "../../lib/visit";
import { useT, type T } from "../../texts";
import { DemoCard } from "./PayWait";

const HOUR_MS = 3_600_000;

/** C-13: over the no-show threshold «pay on site» is not offered (T-PREPAY-REQUIRED). */
export function paymentOf(s: SalonDto, m: MeDto, services: readonly ServiceDto[], totalMinor: number) {
  const usual = resolvePaymentMode(services, s.rules.paymentMode);
  const mode = resolvePaymentMode(services, s.rules.paymentMode, m.mustPrepay);
  return { mode, prepay: prepayAmount(totalMinor, mode, s.rules), forced: m.mustPrepay && usual === "onsite" && mode !== "onsite" };
}

/**
 * E9: the salon's data may be some minutes old, so the prices are asked for again when S-CONFIRM opens. A new price is
 * shown and told about before the client agrees to it. `total`: null until the salon is loaded.
 */
export function useFreshPrice(total: number | null): void {
  const t = useT();
  const seen = useRef<number | null>(null);
  useEffect(() => void queryClient.invalidateQueries({ queryKey: keys.salon }), []);
  useEffect(() => {
    if (priceChanged(seen.current, total)) toast("info", t("t.price_updated", { price: price(total ?? 0, t.lang) }));
    if (total) seen.current = total;
  }, [total, t]);
}

/** Address, price (or «Зараз / На місці») and the rules under it. `firstAt`: the visit's first start. */
export function PriceAndRules({ s, total, prepay, forced, firstAt }: { s: SalonDto; total: number; prepay: number; forced: boolean; firstAt: number }) {
  const t = useT();
  const lang = t.lang;
  const tz = s.timezone;
  const deadline = firstAt - s.rules.cancelDeadlineH * HOUR_MS;
  return (
    <>
      <Card className="divide-y divide-border px-4">
        {s.address && <InfoRow className="py-3.5" left={<IconTile icon={MapPin} />} label={t("s.confirm.where")} value={s.address[lang]} />}
        {prepay === 0 ? (
          <div className="flex items-center justify-between gap-3 py-3">
            <span className="flex flex-col">
              <span className="t-body font-semibold">{t("s.confirm.price")}</span>
              <span className="t-footnote text-text-muted">{t("s.confirm.onsite")}</span>
            </span>
            <span className="t-title tnum whitespace-nowrap">{price(total, lang)}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 py-3.5">
            <p className="flex items-center justify-between gap-3">
              <span className="t-body font-bold">{t("s.confirm.now")}</span>
              <span className="t-title tnum">{price(prepay, lang)}</span>
            </p>
            {prepay < total && (
              <p className="t-body flex justify-between gap-3 text-text-muted">
                {t("s.confirm.rest")}
                <span className="tnum">{price(total - prepay, lang)}</span>
              </p>
            )}
            <p className="t-body flex justify-between gap-3">
              {t("s.confirm.price")}
              <span className="tnum font-bold">{price(total, lang)}</span>
            </p>
          </div>
        )}
      </Card>

      {forced && <p className="t-footnote rounded-lg bg-wait-bg px-4 py-3 text-wait-text">{t("t.prepay_required")}</p>}
      {prepay > 0 && <DemoCard />}
      <p className="t-footnote px-2 text-text-muted">
        {/* A visit so soon that the deadline has passed already: never promise a time in the past. */}
        {deadline > Date.now() ? t("s.confirm.rule", { deadline_date: dateShort(deadline, tz, lang), deadline_time: time(deadline, tz, lang) }) : t("s.confirm.rule.late", { N: s.rules.cancelDeadlineH })}
      </p>
    </>
  );
}

/** Why the booking was refused; what to do about SLOT_TAKEN is the screen's own business. */
export function refused(err: unknown, t: T, upcoming: readonly BookingDto[] | undefined, onTaken: (err: ApiError) => void, retry: () => void): void {
  if (!(err instanceof ApiError)) return errorToast(err);
  haptic.error();
  if (err.code === "SLOT_TAKEN") {
    for (const key of ["slots", "availability", "plans"]) queryClient.removeQueries({ queryKey: [key] });
    onTaken(err);
  } else if (err.code === "LIMIT_ACTIVE") toast("error", t("t.limit_active", { n: upcoming ? groupVisits(upcoming).length : 3 }));
  else if (err.code === "CLIENT_BLOCKED") toast("error", t("s.blocked"));
  else if (err.code === "PREPAY_REQUIRED") {
    toast("error", t("t.prepay_required"));
    queryClient.invalidateQueries({ queryKey: keys.me });
  } else errorToast(err, retry);
}
