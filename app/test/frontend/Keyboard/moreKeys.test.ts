import { describe, expect, test, vi } from "vitest";

vi.mock("../../../logic/app", () => ({ appGlobal: {} }));

import { calendarPageDirection } from "../../../frontend/Calendar/calendarKeys";
import { isRecipientSelectAllKey, parseRecipientList, recipientsClipboardText } from "../../../frontend/Contacts/PersonAutocomplete/recipientKeys";
import { messageClipboardText } from "../../../frontend/Mail/Message/messageClipboard";

type Mods = Partial<{ ctrlKey: boolean, metaKey: boolean, altKey: boolean, shiftKey: boolean, isComposing: boolean }>;
const press = (key: string, mods: Mods = {}) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("calendarPageDirection: листание календаря", () => {
  test("← и Page Up назад, → и Page Down вперёд", () => {
    expect(calendarPageDirection(press("ArrowLeft"))).toBe("previous");
    expect(calendarPageDirection(press("PageUp"))).toBe("previous");
    expect(calendarPageDirection(press("ArrowRight"))).toBe("next");
    expect(calendarPageDirection(press("PageDown"))).toBe("next");
  });
  test("с модификаторами и другими клавишами не листаем", () => {
    expect(calendarPageDirection(press("ArrowLeft", { shiftKey: true }))).toBeNull();
    expect(calendarPageDirection(press("ArrowRight", { metaKey: true }))).toBeNull();
    expect(calendarPageDirection(press("ArrowUp"))).toBeNull();
  });
});

describe("Cmd/Ctrl+A у адресатов", () => {
  test("Cmd+A, Ctrl+A и русская раскладка", () => {
    expect(isRecipientSelectAllKey(press("a", { metaKey: true }))).toBe(true);
    expect(isRecipientSelectAllKey(press("ф", { ctrlKey: true }))).toBe(true);
    expect(isRecipientSelectAllKey(press("a"))).toBe(false);
    expect(isRecipientSelectAllKey(press("a", { metaKey: true, shiftKey: true }))).toBe(false);
  });
  test("все адресаты через запятую и обратно разбираются", () => {
    let text = recipientsClipboardText([
      { name: "User, Test", emailAddress: "a@example.com" },
      { name: "", emailAddress: "b@example.com" },
    ]);
    expect(text).toBe("\"User, Test\" <a@example.com>, b@example.com");
    expect(parseRecipientList(text).recipients.map(r => r.emailAddress)).toEqual(["a@example.com", "b@example.com"]);
  });
});

describe("messageClipboardText: письмо текстом", () => {
  const date = new Date(Date.UTC(2026, 0, 15, 9, 30));
  test("тема, отправитель и дата строками", () => {
    let text = messageClipboardText({ subject: "Report", fromName: "Test User", fromAddress: "user@example.com", date }, "en-US");
    let lines = text.split("\n");
    expect(lines[0]).toBe("Report");
    expect(lines[1]).toContain("Test User <user@example.com>");
    expect(lines[2]).toMatch(/2026/);
  });
  test("без темы, отправителя и даты не падает", () => {
    let text = messageClipboardText({ subject: "", fromName: null, fromAddress: null, date: null });
    expect(text.split("\n")).toHaveLength(1);
    expect(text.length).toBeGreaterThan(0);
  });
});
