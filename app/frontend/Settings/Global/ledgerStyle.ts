import { getLocalStorage } from "../../Util/LocalStorage";

/** Оформление интерфейса: обычное (по умолчанию), «Журнал» — одна сплошная поверхность,
 * шрифты IBM Plex и один акцентный цвет, или «Карандаш» — тетрадная бумага, чернильно-синий
 * акцент, засечки и тонкие рисованные значки. Работает поверх любой темы. */
export type InterfaceStyle = "classic" | "ledger" | "pencil";

export const interfaceStyleSetting = getLocalStorage<InterfaceStyle>("appearance.style", "classic");

export function normalizeInterfaceStyle(value: unknown): InterfaceStyle {
  return value === "ledger" || value === "pencil" ? value : "classic";
}

/** Оформление включается атрибутом data-style на <html> ("ledger" | "pencil");
 * обычный вид атрибут снимает. */
export function applyStyleAttribute(style: InterfaceStyle) {
  if (style == "classic") {
    delete document.documentElement.dataset.style;
  } else {
    document.documentElement.dataset.style = style;
  }
}
