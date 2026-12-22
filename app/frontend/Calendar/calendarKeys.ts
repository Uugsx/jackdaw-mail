import type { ModifierKeyInput } from "../Keyboard/objectKeys";

/** ← и Page Up — назад, → и Page Down — вперёд; с модификаторами не листаем */
export function calendarPageDirection(event: ModifierKeyInput): "previous" | "next" | null {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  switch (event.key) {
    case "ArrowLeft":
    case "PageUp":
      return "previous";
    case "ArrowRight":
    case "PageDown":
      return "next";
    default:
      return null;
  }
}
