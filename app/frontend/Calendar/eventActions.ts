import { get } from "svelte/store";
import { RecurrenceCase, type Event } from "../../logic/Calendar/Event";
import { getDateTimeLocale } from "../../l10n/l10n";
import { selectedEvent } from "./selected";

/** Действия с событием: общие для меню по правой кнопке и клавиш календаря */

/** Одно повторение серии удаляется только из окна события */
export function canDeleteEvent(event: Event): boolean {
  return !!event?.dbID && !event.isIncomingMeeting && event.recurrenceCase != RecurrenceCase.Instance;
}

export function eventClipboardText(event: Event): string {
  const when = event.startTime.toLocaleString(getDateTimeLocale(), { dateStyle: "medium", timeStyle: "short" });
  return `${event.title}\n${when}`;
}

export async function copyEvent(event: Event): Promise<void> {
  await navigator.clipboard.writeText(eventClipboardText(event));
}

export async function deleteEvent(event: Event): Promise<void> {
  await event.deleteIt();
  if (get(selectedEvent) == event) {
    selectedEvent.set(null);
  }
}
