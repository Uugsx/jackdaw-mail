import { describe, expect, test } from "vitest";
import { recipientKeyAction, isEditableElement, recipientClipboardAction, formatRecipient, parseRecipientList } from "../../../../frontend/Contacts/PersonAutocomplete/recipientKeys";

const inEmptyInput = (count: number) => ({ count, selectedIndex: -1, inInput: true, inputEmpty: true });
const onPill = (count: number, selectedIndex: number) => ({ count, selectedIndex, inInput: false, inputEmpty: false });

describe("recipientKeyAction: клавиши у пилюль адресатов", () => {
  test("Backspace и ← в пустом поле ввода выделяют последнюю пилюлю", () => {
    expect(recipientKeyAction("Backspace", inEmptyInput(3))).toEqual({ type: "select", index: 2 });
    expect(recipientKeyAction("ArrowLeft", inEmptyInput(3))).toEqual({ type: "select", index: 2 });
  });

  test("в поле с текстом и в пустом ряду клавиши не трогаем", () => {
    expect(recipientKeyAction("Backspace", { count: 3, selectedIndex: -1, inInput: true, inputEmpty: false }).type).toBe("none");
    expect(recipientKeyAction("Backspace", inEmptyInput(0)).type).toBe("none");
    expect(recipientKeyAction("Delete", inEmptyInput(3)).type).toBe("none");
    expect(recipientKeyAction("a", inEmptyInput(3)).type).toBe("none");
  });

  test("второй Backspace удаляет выделенную и возвращает в поле ввода", () => {
    expect(recipientKeyAction("Backspace", onPill(3, 2))).toEqual({ type: "remove", index: 2, next: null });
  });

  test("Delete удаляет и выделяет следующую, у последней — поле ввода", () => {
    expect(recipientKeyAction("Delete", onPill(3, 0))).toEqual({ type: "remove", index: 0, next: 0 });
    expect(recipientKeyAction("Delete", onPill(3, 2))).toEqual({ type: "remove", index: 2, next: null });
    expect(recipientKeyAction("Delete", onPill(1, 0))).toEqual({ type: "remove", index: 0, next: null });
  });

  test("стрелки двигают выделение, → с последней — в поле ввода", () => {
    expect(recipientKeyAction("ArrowLeft", onPill(3, 2))).toEqual({ type: "select", index: 1 });
    expect(recipientKeyAction("ArrowLeft", onPill(3, 0))).toEqual({ type: "select", index: 0 });
    expect(recipientKeyAction("ArrowRight", onPill(3, 0))).toEqual({ type: "select", index: 1 });
    expect(recipientKeyAction("ArrowRight", onPill(3, 2))).toEqual({ type: "input" });
  });

  test("Esc снимает выделение", () => {
    expect(recipientKeyAction("Escape", onPill(3, 1))).toEqual({ type: "input" });
  });

  test("без выделения или с устаревшим индексом — ничего", () => {
    expect(recipientKeyAction("Delete", onPill(3, -1)).type).toBe("none");
    expect(recipientKeyAction("Delete", onPill(2, 5)).type).toBe("none");
  });
});

describe("isEditableElement", () => {
  test("поля ввода и редактируемый текст", () => {
    expect(isEditableElement({ tagName: "INPUT" } as any)).toBe(true);
    expect(isEditableElement({ tagName: "TEXTAREA" } as any)).toBe(true);
    expect(isEditableElement({ tagName: "DIV", isContentEditable: true } as any)).toBe(true);
    expect(isEditableElement({ tagName: "BUTTON", isContentEditable: false } as any)).toBe(false);
    expect(isEditableElement(null)).toBe(false);
  });
});

const keys = (key: string, mods: Partial<{ ctrlKey: boolean, metaKey: boolean, altKey: boolean, shiftKey: boolean }> = {}) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("recipientClipboardAction: копирование пилюли", () => {
  test("Cmd+C и Ctrl+C копируют, Cmd+X вырезает", () => {
    expect(recipientClipboardAction(keys("c", { metaKey: true }))).toBe("copy");
    expect(recipientClipboardAction(keys("c", { ctrlKey: true }))).toBe("copy");
    expect(recipientClipboardAction(keys("x", { metaKey: true }))).toBe("cut");
  });

  test("русская раскладка и Caps Lock не мешают", () => {
    expect(recipientClipboardAction(keys("с", { metaKey: true }))).toBe("copy");
    expect(recipientClipboardAction(keys("ч", { ctrlKey: true }))).toBe("cut");
    expect(recipientClipboardAction(keys("C", { metaKey: true }))).toBe("copy");
  });

  test("без модификатора, с Shift или Alt ничего не делаем", () => {
    expect(recipientClipboardAction(keys("c"))).toBeNull();
    expect(recipientClipboardAction(keys("c", { metaKey: true, shiftKey: true }))).toBeNull();
    expect(recipientClipboardAction(keys("c", { metaKey: true, altKey: true }))).toBeNull();
    expect(recipientClipboardAction(keys("v", { metaKey: true }))).toBeNull();
  });
});

describe("formatRecipient", () => {
  test("имя и адрес как в Outlook", () => {
    expect(formatRecipient("Test User", "user@example.com")).toBe("Test User <user@example.com>");
  });
  test("без имени или имя равно адресу: только адрес", () => {
    expect(formatRecipient("", "user@example.com")).toBe("user@example.com");
    expect(formatRecipient(null, "user@example.com")).toBe("user@example.com");
    expect(formatRecipient("USER@example.com", "user@example.com")).toBe("user@example.com");
  });
  test("имя с запятой берём в кавычки, чтобы вставка не разбила его", () => {
    expect(formatRecipient("User, Test", "user@example.com")).toBe("\"User, Test\" <user@example.com>");
  });
});

describe("parseRecipientList: вставка строки адресов", () => {
  test("несколько адресов через запятую, точку с запятой и перевод строки", () => {
    let { recipients, rest } = parseRecipientList("Test User <user@example.com>, other@example.org;\nthird@example.net");
    expect(recipients).toEqual([
      { name: "Test User", emailAddress: "user@example.com" },
      { name: "", emailAddress: "other@example.org" },
      { name: "", emailAddress: "third@example.net" },
    ]);
    expect(rest).toBe("");
  });

  test("запятая внутри кавычек не делит имя", () => {
    expect(parseRecipientList("\"User, Test\" <user@example.com>").recipients)
      .toEqual([{ name: "User, Test", emailAddress: "user@example.com" }]);
  });

  test("результат formatRecipient разбирается обратно", () => {
    let text = [formatRecipient("User, Test", "a@example.com"), formatRecipient("", "b@example.com")].join(", ");
    expect(parseRecipientList(text).recipients.map(r => r.emailAddress)).toEqual(["a@example.com", "b@example.com"]);
  });

  test("повторы убираем, мусор оставляем в поле", () => {
    let { recipients, rest } = parseRecipientList("a@example.com, A@example.com, просто текст");
    expect(recipients).toEqual([{ name: "", emailAddress: "a@example.com" }]);
    expect(rest).toBe("просто текст");
  });

  test("обычный текст без адреса не трогаем", () => {
    expect(parseRecipientList("Иван").recipients).toEqual([]);
    expect(parseRecipientList("").recipients).toEqual([]);
  });

  test("mailto: снимаем", () => {
    expect(parseRecipientList("mailto:user@example.com").recipients)
      .toEqual([{ name: "", emailAddress: "user@example.com" }]);
  });
});
