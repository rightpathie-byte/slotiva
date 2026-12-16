// S-ADM-BOOKING (F-A2): client with call / message, details, history and the actions the booking allows right now.
// Cancelling asks first (D-ADM-CANCEL); moving picks a master and a time in the same sheet.
import { MessageCircle, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import type { AdminBookingCardDto, AdminMasterDto } from "../../../../shared/types";
import { MINUTE_MS, utcToLocal } from "../../../../src/core/time";
import { ApiError } from "../../api/client";
import { useAdminCard, useBookingAction, useRemindNow, type BookingAction } from "../../api/admin";
import { useMe } from "../../api/queries";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import { ScreenError } from "../../components/QueryState";
import { Skeleton } from "../../components/Skeleton";
import { SlotChip } from "../../components/SlotChip";
import { StatusBadge } from "../../components/StatusBadge";
import { SummaryRow } from "../../components/SummaryRow";
import { dateShort, price, time, timeRange } from "../../lib/format";
import { forward } from "../../lib/nav";
import { holdsTime } from "../../lib/schedule";
import { openTelegramLink } from "../../lib/telegram";
import { useNow } from "../../lib/useNow";
import { useT } from "../../texts";
import { TimePicker } from "./TimePicker";

const LINK = "pressable inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-surface-soft px-4 t-body font-semibold text-soft-text";

export function CallLink({ phone }: { phone: string }) {
  const t = useT();
  return (
    <a href={`tel:${phone}`} className={LINK}>
      <Phone size={18} aria-hidden="true" />
      {t("adm.b.call")}
    </a>
  );
}

/** «Подзвонити» · «Написати»: whatever contact there is. */
export function ContactLinks({ phone, username }: { phone: string | null; username: string | null }) {
  const t = useT();
  if (!phone && !username) return null;
  return (
    <div className="flex gap-2">
      {phone && <CallLink phone={phone} />}
      {username && (
        <button type="button" className={LINK} onClick={() => openTelegramLink(`https://t.me/${username}`)}>
          <MessageCircle size={18} aria-hidden="true" />
          {t("adm.b.message")}
        </button>
      )}
    </div>
  );
}

interface Props {
  id: string | null;
  masters: AdminMasterDto[];
  tz: string;
  onClose: () => void;
}

export function BookingSheet({ id, masters, tz, onClose }: Props) {
  // The last card stays while the sheet slides away.
  const [shown, setShown] = useState<string | null>(id);
  useEffect(() => {
    if (id) setShown(id);
  }, [id]);
  const card = useAdminCard(id ?? shown);
  const t = useT();
  const missing = card.error instanceof ApiError && card.error.code === "NOT_FOUND";
  return (
    <BottomSheet open={id !== null} onClose={onClose}>
      {missing ? (
        <p className="t-body py-8 text-center text-text-muted">{t("adm.b.missing")}</p>
      ) : card.error ? (
        <ScreenError error={card.error} onRetry={() => card.refetch()} />
      ) : card.data ? (
        <CardBody key={card.data.booking.id} card={card.data} masters={masters} tz={tz} onClose={onClose} />
      ) : (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-11 w-full rounded-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}
    </BottomSheet>
  );
}

function CardBody({ card, masters, tz, onClose }: { card: AdminBookingCardDto; masters: AdminMasterDto[]; tz: string; onClose: () => void }) {
  const t = useT();
  const lang = t.lang;
  const now = useNow();
  const { booking: b, client: c } = card;
  const [mode, setMode] = useState<"main" | "cancel" | "move">("main");
  const [masterId, setMasterId] = useState(b.masterId);
  const [date, setDate] = useState(() => utcToLocal(Math.max(b.startAt, Date.now()), tz).date);
  const [startAt, setStartAt] = useState<number | null>(null);

  const nameOf = (mid: string) => masters.find((m) => m.id === mid)?.name ?? "";
  const action = useBookingAction("admin", { tz, master: nameOf(masterId) });
  const remind = useRemindNow();
  const demo = useMe().data?.mode === "demo";
  const busy = action.isPending ? action.variables?.action : null;
  const run = (a: BookingAction, extra: { startAt?: number; master?: string } = {}, close = false) =>
    action.mutate({ id: b.id, action: a, version: b.version, ...extra }, { onSuccess: close ? onClose : undefined });

  const when = { date: dateShort(b.startAt, tz, lang), time: time(b.startAt, tz, lang) };

  if (mode === "cancel") {
    return (
      <div className="flex flex-col gap-4">
        <p className="t-body">{t(b.source === "phone" ? "d.adm_cancel.phone" : b.prepayMinor > 0 && (b.status === "confirmed" || b.status === "pending_approval") ? "d.adm_cancel.refund" : "d.adm_cancel", { client: b.clientName, ...when })}</p>
        <Button size="lg" variant="danger" block loading={busy === "cancel"} onClick={() => run("cancel", {}, true)}>
          {t("d.cancel.cta")}
        </Button>
        <Button size="lg" variant="soft" block onClick={() => setMode("main")}>
          {t("d.cancel.keep")}
        </Button>
      </div>
    );
  }

  if (mode === "move") {
    const able = masters.filter((m) => m.id === b.masterId || (m.visible && b.items.every((i) => m.serviceIds.includes(i.serviceId))));
    const master = able.find((m) => m.id === masterId);
    return (
      <div className="flex flex-col gap-4">
        <h2 className="t-title">{t("s.time.title.resch")}</h2>
        {able.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {able.map((m) => (
              <SlotChip
                key={m.id}
                wide
                label={m.name}
                selected={m.id === masterId}
                onClick={() => {
                  setMasterId(m.id);
                  setStartAt(null);
                }}
              />
            ))}
          </div>
        )}
        {master && (
          <TimePicker
            master={master}
            tz={tz}
            durationMin={Math.round((b.endAt - b.startAt) / MINUTE_MS)}
            ignoreId={b.id}
            date={date}
            onDate={(d) => {
              setDate(d);
              setStartAt(null);
            }}
            value={startAt}
            onPick={setStartAt}
          />
        )}
        <div className="sticky bottom-0 flex flex-col gap-2.5 bg-surface pt-2">
          <Button
            size="lg"
            block
            disabled={startAt === null || (startAt === b.startAt && masterId === b.masterId)}
            loading={busy === "reschedule"}
            onClick={() => startAt !== null && run("reschedule", { startAt, master: masterId }, true)}
          >
            {startAt === null ? t("adm.b.reschedule") : t("d.resch.cta", { new_time: time(startAt, tz, lang) })}
          </Button>
          <Button variant="soft" block onClick={() => setMode("main")}>
            {t("d.resch.keep")}
          </Button>
        </div>
      </div>
    );
  }

  const started = b.startAt <= now;
  const future = !started && holdsTime(b);
  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="t-title [overflow-wrap:anywhere]">{b.clientName}</h2>
          {c.phone && <span className="t-callout tnum text-text-muted">{c.phone}</span>}
        </div>
        <StatusBadge status={b.status} />
      </header>

      <ContactLinks phone={c.phone} username={c.username} />

      <div className="divide-y divide-border">
        <SummaryRow label={t("adm.b.services")} value={b.items.map((i) => i.name[lang]).join(", ")} />
        <SummaryRow label={t("adm.b.master")} value={nameOf(b.masterId)} />
        <SummaryRow label={t("adm.b.time")} value={<span className="tnum">{`${when.date} · ${timeRange(b.startAt, b.endAt, tz, lang)}`}</span>} />
        <SummaryRow label={t("adm.b.total")} value={<span className="tnum">{price(b.totalMinor, lang)}</span>} />
        <SummaryRow label={t("adm.b.payment")} value={b.prepayMinor > 0 ? t("adm.b.prepay", { prepay: price(b.prepayMinor, lang) }) : t("adm.b.onsite")} />
        <SummaryRow label={t("adm.b.source")} value={t(b.source === "phone" ? "adm.b.source.phone" : "adm.b.source.telegram")} />
      </div>

      <section className="flex flex-col gap-1.5">
        <h3 className="t-footnote font-semibold text-text-muted">{t("adm.b.history")}</h3>
        <p className="t-callout">{[t.plural("adm.b.visits", c.visits), t.plural("adm.b.no_shows", c.noShows), t.plural("adm.b.late", c.lateCancels)].join(" · ")}</p>
        {card.history.slice(0, 5).map((h) => (
          <div key={h.id} className="flex items-center justify-between gap-3">
            <span className="t-footnote min-w-0 truncate text-text-muted">
              <span className="tnum">{dateShort(h.startAt, tz, lang)}</span> · {h.services.map((s) => s[lang]).join(", ")}
            </span>
            <StatusBadge status={h.status} />
          </div>
        ))}
        {(!b.synthetic || c.visits + c.noShows + card.history.length > 0) && (
          <Button variant="ghost" className="-ml-5 self-start" onClick={() => forward(`/admin/clients/${encodeURIComponent(c.id)}`)}>
            {t("adm.cl.card")}
          </Button>
        )}
      </section>

      {b.status === "pending_approval" && (
        <div className="flex gap-2">
          <Button className="flex-1" loading={busy === "approve"} disabled={action.isPending} onClick={() => run("approve")}>
            {t("adm.b.approve")}
          </Button>
          <Button variant="danger" className="flex-1" loading={busy === "decline"} disabled={action.isPending} onClick={() => run("decline", {}, true)}>
            {t("adm.b.decline")}
          </Button>
        </div>
      )}
      {future && (
        <div className="flex gap-2">
          {!b.synthetic && (
            <Button variant="soft" className="flex-1" disabled={action.isPending} onClick={() => setMode("move")}>
              {t("adm.b.reschedule")}
            </Button>
          )}
          {b.status !== "pending_approval" && (
            <Button variant="ghost" className="flex-1" disabled={action.isPending} onClick={() => setMode("cancel")}>
              {t("adm.b.cancel")}
            </Button>
          )}
        </div>
      )}
      {demo && future && !b.synthetic && b.status === "confirmed" && c.hasTelegram && (
        <Button variant="soft" block loading={remind.isPending} onClick={() => remind.mutate(b.id)}>
          {t("adm.b.remind")}
        </Button>
      )}
      {started && <AttendanceButtons status={b.status} busy={busy} onMark={(a) => run(a)} />}
    </div>
  );
}

/** «Прийшов» / «Не прийшов»: the mark already made is not offered again, the other one can fix a mistake. */
export function AttendanceButtons({ status, busy, onMark }: { status: string; busy?: string | null; onMark: (a: "arrived" | "no-show") => void }) {
  const t = useT();
  const arrived = status === "confirmed" || status === "no_show";
  const noShow = status === "confirmed" || status === "completed";
  if (!arrived && !noShow) return null;
  return (
    <div className="flex gap-2">
      {arrived && (
        <Button className="flex-1" loading={busy === "arrived"} disabled={!!busy} onClick={() => onMark("arrived")}>
          {t("adm.b.arrived")}
        </Button>
      )}
      {noShow && (
        <Button variant="danger" className="flex-1" loading={busy === "no-show"} disabled={!!busy} onClick={() => onMark("no-show")}>
          {t("adm.b.no_show")}
        </Button>
      )}
    </div>
  );
}
