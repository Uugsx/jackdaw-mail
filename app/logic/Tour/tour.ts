import { writable } from "svelte/store";

export type TourName = "free" | "pro";
type TourState = "pending" | "done";

const kKeys: Record<TourName, string> = {
  free: "tour.free",
  pro: "tour.pro",
};

/** Растёт при каждом изменении отметок, чтобы интерфейс перепроверил, что показывать */
export const tourRevision = writable(0);

function setState(name: TourName, state: TourState): void {
  localStorage.setItem(kKeys[name], state);
  tourRevision.update(revision => revision + 1);
}

/**
 * Один раз решает, кому нужен тур. Тем, кто уже пользуется программой,
 * после обновления он не показывается.
 */
export function initTours(hasAccounts: boolean, hasPro: boolean): void {
  if (!localStorage.getItem(kKeys.free)) {
    setState("free", hasAccounts ? "done" : "pending");
  }
  if (!localStorage.getItem(kKeys.pro)) {
    setState("pro", hasAccounts && hasPro ? "done" : "pending");
  }
}

export function nextTour(hasAccounts: boolean, hasPro: boolean): TourName | null {
  if (!hasAccounts) {
    return null;
  }
  if (localStorage.getItem(kKeys.free) == "pending") {
    return "free";
  }
  if (hasPro && localStorage.getItem(kKeys.pro) == "pending") {
    return "pro";
  }
  return null;
}

export function finishTour(name: TourName): void {
  setState(name, "done");
}

/** Повтор из настроек. Тур Pro появится, только если Pro активен */
export function replayTours(): void {
  setState("free", "pending");
  setState("pro", "pending");
}
