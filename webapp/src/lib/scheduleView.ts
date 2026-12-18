// What «Увесь день» shows. Apart from the screen: the demo switch resets it without loading the admin's part.

export type View = "list" | "grid" | "week";
/** Survives a trip to another screen. */
export const ui: { view: View; date: string | null; masterId: string | null } = { view: "list", date: null, masterId: null };
/** Demo: after another niche or a reset the chosen master may not exist. */
export function resetScheduleView(): void {
  Object.assign(ui, { view: "list", date: null, masterId: null });
}
/** Set right before opening /admin/day: that day, today by default. The chosen view stays, unless it is the week. */
export function openDay(date: string | null = null): void {
  Object.assign(ui, { date, view: ui.view === "week" ? "list" : ui.view });
}
