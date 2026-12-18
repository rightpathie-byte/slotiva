// #/go/{payload} — deep links from bot buttons (04-flows §1): rebook_{id} → S-TIME with that visit's services and
// master; resch_{id} → S-TIME in reschedule mode; bk_{id} → «Мої записи». A booking that no longer exists
// (demo refreshed, F-D3) → toast and the home screen.
import { useEffect } from "react";
import { useParams } from "wouter";
import { get } from "../../api/client";
import { errorToast } from "../../api/mutations";
import { keys, queryClient, useMe, useSalon } from "../../api/queries";
import type { BookingDto } from "../../../../shared/types";
import { Screen } from "../../components/Screen";
import { Skeleton } from "../../components/Skeleton";
import { toast } from "../../components/Toast";
import { canMove } from "../../lib/booking";
import { failed } from "../../lib/failed";
import { jump } from "../../lib/nav";
import { visitOf } from "../../lib/visit";
import { getLang, text } from "../../texts";
import { startRebook, startReschedule } from "./MyBookings";

/** The booking and, when it is part of a visit to several masters, the rest of that visit. */
async function findVisit(id: string): Promise<BookingDto[]> {
  for (const tab of ["upcoming", "past"] as const) {
    const list = await queryClient.fetchQuery({ queryKey: keys.my(tab), queryFn: () => get<{ bookings: BookingDto[] }>(`/bookings/my?tab=${tab}`).then((r) => r.bookings) });
    const hit = visitOf(list, id);
    if (hit.length > 0) return hit;
  }
  return [];
}

export function Go() {
  const { payload } = useParams<{ payload: string }>();
  const salon = useSalon();
  const me = useMe();

  const bad = failed(salon, me);

  useEffect(() => {
    const s = salon.data;
    if (!s || !me.data) return;
    const demo = me.data.mode === "demo";
    const m = /^(rebook|resch|bk)_(.+)$/.exec(payload ?? "");
    if (!m) return jump("/");
    const [, kind, id] = m as unknown as [string, "rebook" | "resch" | "bk", string];
    if (kind === "bk") return jump("/my");
    findVisit(id)
      .then((visit) => {
        const b = visit[0];
        if (!b) {
          // The demo text explains a refreshed sandbox; in production the list itself is the answer.
          if (!demo) return jump("/my");
          toast("info", text(getLang(), "t.not_found"));
          return jump("/");
        }
        // Replace this transit screen in history: «Назад» must not land here again.
        history.replaceState(null, "", "#/");
        if (kind === "rebook") startRebook(visit, s);
        else if (visit.every((x) => canMove(x))) startReschedule(visit, s);
        else {
          // An old message: say so before the client picks a new time. What can still be done is in «Мої записи».
          if (!visit.some((x) => canMove(x)) && visit.some((x) => x.status === "confirmed")) toast("info", text(getLang(), "e.resch_late"));
          jump("/my");
        }
      })
      .catch((err) => {
        errorToast(err);
        jump("/");
      });
  }, [salon.data, me.data, payload]);

  useEffect(() => {
    if (!bad) return;
    errorToast(bad.error);
    jump("/");
  }, [bad]);

  return (
    <Screen>
      <div className="flex flex-col gap-2.5 px-3 pt-4">
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    </Screen>
  );
}
