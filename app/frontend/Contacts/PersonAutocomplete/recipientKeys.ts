import { objectKeyCommand, type ModifierKeyInput } from "../../Keyboard/objectKeys";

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

/** Что сделать с выделенной пилюлей по Cmd/Ctrl+C и Cmd/Ctrl+X */
export type RecipientClipboardAction = "copy" | "cut" | null;

export function recipientClipboardAction(event: ModifierKeyInput): RecipientClipboardAction {
  if (!(event.ctrlKey || event.metaKey)) {
    return null;
  }
  let command = objectKeyCommand(event);
  return command == "copy" || command == "cut" ? command : null;
}

/** Адресат как в Outlook при копировании: «Имя <адрес>», без имени только адрес */
export function formatRecipient(name: string | null | undefined, emailAddress: string): string {
  let cleanName = (name ?? "").trim();
  if (!cleanName || cleanName.toLowerCase() == emailAddress.toLowerCase()) {
    return emailAddress;
  }
  if (/[,;<>"]/.test(cleanName)) {
    cleanName = `"${cleanName.replace(/"/g, "")}"`;
  }
  return `${cleanName} <${emailAddress}>`;
}

export interface ParsedRecipient {
  name: string;
  emailAddress: string;
}

const kEmailPattern = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

/** Делит текст на части по запятым, точкам с запятой и переводам строк вне кавычек и угловых скобок */
function splitRecipientText(text: string): string[] {
  let parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let inBrackets = false;
  for (let char of text) {
    if (char == '"') {
      inQuotes = !inQuotes;
    } else if (char == "<" && !inQuotes) {
      inBrackets = true;
    } else if (char == ">" && !inQuotes) {
      inBrackets = false;
    }
    if (!inQuotes && !inBrackets && (char == "," || char == ";" || char == "\n" || char == "\r")) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts.map(part => part.trim()).filter(Boolean);
}

function parseOneRecipient(part: string): ParsedRecipient | null {
  let bracket = part.match(/^(.*)<\s*([^<>]+?)\s*>\s*$/s);
  if (bracket) {
    let emailAddress = bracket[2].replace(/^mailto:/i, "").trim();
    if (!kEmailPattern.test(emailAddress)) {
      return null;
    }
    let name = bracket[1].trim().replace(/^"(.*)"$/s, "$1").trim();
    return { name, emailAddress };
  }
  let emailAddress = part.replace(/^mailto:/i, "").trim();
  return kEmailPattern.test(emailAddress) ? { name: "", emailAddress } : null;
}

/**
 * Разбирает вставленную строку адресов («Имя <a@b>, c@d; …»).
 * `rest` — части, которые не похожи на адрес: их оставляем в поле ввода.
 */
export function parseRecipientList(text: string): { recipients: ParsedRecipient[], rest: string } {
  let recipients: ParsedRecipient[] = [];
  let rest: string[] = [];
  let seen = new Set<string>();
  for (let part of splitRecipientText(text ?? "")) {
    let parsed = parseOneRecipient(part);
    if (!parsed) {
      rest.push(part);
      continue;
    }
    let key = parsed.emailAddress.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      recipients.push(parsed);
    }
  }
  return { recipients, rest: rest.join(", ") };
}

/** Cmd/Ctrl+A у пилюль: выделить всех адресатов поля */
export function isRecipientSelectAllKey(event: ModifierKeyInput): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) {
    return false;
  }
  let key = event.key.toLowerCase();
  return key == "a" || key == "ф";
}

/** Несколько адресатов для буфера: через запятую, вставка в поле адреса разберёт их обратно */
export function recipientsClipboardText(recipients: { name?: string | null, emailAddress: string }[]): string {
  return recipients.map(recipient => formatRecipient(recipient.name, recipient.emailAddress)).join(", ");
}
