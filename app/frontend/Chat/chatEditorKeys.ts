import type { ModifierKeyInput } from "../Keyboard/objectKeys";

export type ChatEditorKeyAction = "send" | "cancelReply" | null;

/**
 * Клавиши поля сообщения чата, как в Teams и Slack:
 * Enter отправляет (если включено), Shift+Enter переносит строку,
 * Cmd/Ctrl+Enter отправляет всегда, Esc отменяет ответ на сообщение.
 */
export function chatEditorKeyAction(event: ModifierKeyInput, options: { enterSends: boolean, replying: boolean }): ChatEditorKeyAction {
  if (event.isComposing) {
    return null;
  }
  if (event.key == "Enter" && !event.altKey && !event.shiftKey) {
    if (event.ctrlKey || event.metaKey) {
      return "send";
    }
    return options.enterSends ? "send" : null;
  }
  if (event.key == "Escape" && options.replying && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    return "cancelReply";
  }
  return null;
}
