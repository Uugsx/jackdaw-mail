import { getLocalStorage } from "../../Util/LocalStorage";

/** Оформление интерфейса: обычное (по умолчанию) или «Журнал» — одна сплошная поверхность,
 * шрифты IBM Plex и один акцентный цвет. Работает поверх любой темы. */
export type InterfaceStyle = "classic" | "ledger";

export const interfaceStyleSetting = getLocalStorage<InterfaceStyle>("appearance.style", "classic");

export function normalizeInterfaceStyle(value: unknown): InterfaceStyle {
  return value === "ledger" ? "ledger" : "classic";
}

/** «Журнал» включается атрибутом data-style="ledger" на <html>; обычный вид атрибут снимает. */
export function applyStyleAttribute(style: InterfaceStyle) {
  if (style == "ledger") {
    document.documentElement.dataset.style = "ledger";
  } else {
    delete document.documentElement.dataset.style;
  }
}
