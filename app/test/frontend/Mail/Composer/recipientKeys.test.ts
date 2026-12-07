import { describe, expect, test } from "vitest";
import { recipientKeyAction, isEditableElement } from "../../../../frontend/Contacts/PersonAutocomplete/recipientKeys";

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
