/** Что сделать с пилюлями адресатов по нажатию клавиши (как в Outlook и Gmail) */
export type RecipientKeyAction =
  | { type: "none" }
  /** Выделить пилюлю и перевести на неё фокус */
  | { type: "select", index: number }
  /** Удалить пилюлю; затем выделить пилюлю `next` (индекс после удаления) или, если null, перейти в поле ввода */
  | { type: "remove", index: number, next: number | null }
  /** Снять выделение и перейти в поле ввода этого ряда */
  | { type: "input" };

export interface RecipientKeyState {
  /** Сколько адресатов в поле */
  count: number;
  /** Выделенная пилюля или -1 */
  selectedIndex: number;
  /** Клавиша нажата в поле ввода адреса */
  inInput: boolean;
  /** Поле ввода пустое */
  inputEmpty: boolean;
}

export function recipientKeyAction(key: string, state: RecipientKeyState): RecipientKeyAction {
  let { count, selectedIndex, inInput, inputEmpty } = state;
  if (inInput) {
    // В поле с текстом клавиши правят текст
    if (!inputEmpty || count == 0) {
      return { type: "none" };
    }
    if (key == "Backspace" || key == "ArrowLeft") {
      return { type: "select", index: count - 1 };
    }
    return { type: "none" };
  }
  if (selectedIndex < 0 || selectedIndex >= count) {
    return { type: "none" };
  }
  switch (key) {
    case "Delete":
      // После удаления на этом месте оказывается следующая пилюля
      return { type: "remove", index: selectedIndex, next: selectedIndex < count - 1 ? selectedIndex : null };
    case "Backspace":
      return { type: "remove", index: selectedIndex, next: null };
    case "ArrowLeft":
      return { type: "select", index: Math.max(0, selectedIndex - 1) };
    case "ArrowRight":
      return selectedIndex < count - 1 ? { type: "select", index: selectedIndex + 1 } : { type: "input" };
    case "Escape":
      return { type: "input" };
    default:
      return { type: "none" };
  }
}

/** Фокус в поле, где клавиши правят текст: тогда пилюлю не трогаем */
export function isEditableElement(el: Element | null): boolean {
  if (!el) {
    return false;
  }
  let html = el as HTMLElement;
  return html.tagName == "INPUT" || html.tagName == "TEXTAREA" || html.tagName == "SELECT" || !!html.isContentEditable;
}
