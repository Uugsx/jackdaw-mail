import type { ModifierKeyInput } from "./objectKeys";

export type GlobalKeyCommand = "search" | "showShortcuts";

/**
 * Общие клавиши окна, как в Outlook: поиск (F3, в macOS ещё Cmd+F)
 * и список горячих клавиш по «?» вне полей ввода.
 * Ctrl+F в Windows занят пересылкой письма (Outlook), Ctrl+E — «Изменить как новое»,
 * поэтому там поиск остаётся на F3 и Ctrl+K (меню «Вид»).
 */
export function globalKeyCommand(event: ModifierKeyInput & { code?: string }, options: { isMac: boolean, typing: boolean }): GlobalKeyCommand | null {
  if (event.isComposing) {
    return null;
  }
  let key = event.key.toLowerCase();
  let noMods = !event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.key == "F3" && noMods && !event.shiftKey) {
    return "search";
  }
  if (event.altKey || (event.shiftKey && event.key != "?")) {
    return null;
  }
  let isF = key == "f" || key == "а" || event.code == "KeyF";
  if (options.isMac && event.metaKey && !event.ctrlKey && isF) {
    return "search";
  }
  if (event.key == "?" && !event.ctrlKey && !event.metaKey && !options.typing) {
    return "showShortcuts";
  }
  return null;
}
