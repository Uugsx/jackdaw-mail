/**
 * Стандартные клавиши для выделенного объекта (событие, контакт, пилюля адресата), как в Outlook:
 * Cmd/Ctrl+C копирует, Cmd/Ctrl+X вырезает, Delete удаляет, Enter открывает, Esc снимает выделение.
 * Только разбор нажатия: что делать, решает раздел программы.
 */
export type ObjectKeyCommand = "copy" | "cut" | "delete" | "open" | "deselect";

export interface ModifierKeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}

export function objectKeyCommand(event: ModifierKeyInput): ObjectKeyCommand | null {
  if (event.isComposing || event.altKey) {
    return null;
  }
  let mod = event.ctrlKey || event.metaKey;
  if (mod) {
    if (event.shiftKey) {
      return null;
    }
    let key = event.key.toLowerCase();
    // Русская раскладка: те же физические клавиши дают «с» и «ч»
    if (key == "c" || key == "с") {
      return "copy";
    }
    if (key == "x" || key == "ч") {
      return "cut";
    }
    return null;
  }
  if (event.shiftKey) {
    return null;
  }
  switch (event.key) {
    case "Delete":
    case "Backspace":
      return "delete";
    case "Enter":
      return "open";
    case "Escape":
      return "deselect";
    default:
      return null;
  }
}

/** Фокус в поле, где клавиши правят текст: тогда объект не трогаем */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return !!target.closest("input, textarea, select, [contenteditable=''], [contenteditable=true], [role=textbox]");
}

/** Выделен текст: Cmd+C копирует его, а не объект */
export function hasTextSelection(): boolean {
  let active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    return active.selectionStart != active.selectionEnd;
  }
  return !!document.getSelection()?.toString();
}

/** Открыт диалог, меню или карточка (`.popup` есть в документе, только пока открыт): клавиши принадлежат им */
export function isOverlayOpen(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest("[role=dialog], [aria-modal=true], dialog, .popup, [role=menu]")) {
    return true;
  }
  return !!document.querySelector("[aria-modal=true], dialog[open], .popup");
}

/** Фокус на кнопке или ссылке: Enter и Esc остаются за ней */
export function isControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest("button, a[href], [role=button], [role=link], [role=tab]");
}
