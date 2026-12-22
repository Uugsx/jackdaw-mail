import { describe, expect, test } from "vitest";
import { objectKeyCommand } from "../../../frontend/Keyboard/objectKeys";
import { globalKeyCommand } from "../../../frontend/Keyboard/globalKeys";
import { chatEditorKeyAction } from "../../../frontend/Chat/chatEditorKeys";
import { shortcutKeysForPlatform, shortcutReference, withShortcutHint } from "../../../frontend/Keyboard/shortcutReference";

type Mods = Partial<{ ctrlKey: boolean, metaKey: boolean, altKey: boolean, shiftKey: boolean, isComposing: boolean, code: string }>;
const press = (key: string, mods: Mods = {}) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("objectKeyCommand: клавиши выделенного объекта", () => {
  test("Cmd/Ctrl+C и Cmd/Ctrl+X", () => {
    expect(objectKeyCommand(press("c", { metaKey: true }))).toBe("copy");
    expect(objectKeyCommand(press("c", { ctrlKey: true }))).toBe("copy");
    expect(objectKeyCommand(press("с", { metaKey: true }))).toBe("copy");
    expect(objectKeyCommand(press("x", { ctrlKey: true }))).toBe("cut");
  });
  test("Delete, Backspace, Enter, Esc без модификаторов", () => {
    expect(objectKeyCommand(press("Delete"))).toBe("delete");
    expect(objectKeyCommand(press("Backspace"))).toBe("delete");
    expect(objectKeyCommand(press("Enter"))).toBe("open");
    expect(objectKeyCommand(press("Escape"))).toBe("deselect");
  });
  test("Shift, Alt и набор через IME не перехватываем", () => {
    expect(objectKeyCommand(press("Delete", { shiftKey: true }))).toBeNull();
    expect(objectKeyCommand(press("c", { metaKey: true, altKey: true }))).toBeNull();
    expect(objectKeyCommand(press("Enter", { isComposing: true }))).toBeNull();
    expect(objectKeyCommand(press("Enter", { metaKey: true }))).toBeNull();
    expect(objectKeyCommand(press("a"))).toBeNull();
  });
});

describe("globalKeyCommand: поиск и список клавиш", () => {
  const mac = { isMac: true, typing: false };
  const win = { isMac: false, typing: false };
  test("F3 ищет везде, Cmd+F только в macOS", () => {
    expect(globalKeyCommand(press("F3"), win)).toBe("search");
    expect(globalKeyCommand(press("f", { metaKey: true }), mac)).toBe("search");
    expect(globalKeyCommand(press("а", { metaKey: true, code: "KeyF" }), mac)).toBe("search");
  });
  test("Ctrl+F в Windows оставлен пересылке, Ctrl+E — «Изменить как новое»", () => {
    expect(globalKeyCommand(press("f", { ctrlKey: true }), win)).toBeNull();
    expect(globalKeyCommand(press("e", { ctrlKey: true }), win)).toBeNull();
  });
  test("? открывает список, но не в поле ввода", () => {
    expect(globalKeyCommand(press("?", { shiftKey: true }), win)).toBe("showShortcuts");
    expect(globalKeyCommand(press("?", { shiftKey: true }), { isMac: false, typing: true })).toBeNull();
  });
});

describe("chatEditorKeyAction: поле сообщения чата", () => {
  const enterSends = { enterSends: true, replying: false };
  test("Enter отправляет, Shift+Enter — новая строка", () => {
    expect(chatEditorKeyAction(press("Enter"), enterSends)).toBe("send");
    expect(chatEditorKeyAction(press("Enter", { shiftKey: true }), enterSends)).toBeNull();
  });
  test("Cmd/Ctrl+Enter отправляет и при выключенном Enter", () => {
    expect(chatEditorKeyAction(press("Enter"), { enterSends: false, replying: false })).toBeNull();
    expect(chatEditorKeyAction(press("Enter", { metaKey: true }), { enterSends: false, replying: false })).toBe("send");
  });
  test("Esc отменяет ответ, без ответа ничего не делает", () => {
    expect(chatEditorKeyAction(press("Escape"), { enterSends: true, replying: true })).toBe("cancelReply");
    expect(chatEditorKeyAction(press("Escape"), enterSends)).toBeNull();
  });
  test("набор через IME не отправляет", () => {
    expect(chatEditorKeyAction(press("Enter", { isComposing: true }), enterSends)).toBeNull();
  });
});

describe("shortcutReference: справочник", () => {
  test("Mod превращается в ⌘ или Ctrl", () => {
    expect(shortcutKeysForPlatform({ label: "", keys: ["Mod+R"] }, true)).toEqual(["⌘+R"]);
    expect(shortcutKeysForPlatform({ label: "", keys: ["Mod+Shift+R"] }, false)).toEqual(["Ctrl+Shift+R"]);
    expect(shortcutKeysForPlatform({ label: "", keys: ["Mod+L", "Ctrl+F"], macKeys: ["⌘+J"] }, true)).toEqual(["⌘+J"]);
    expect(withShortcutHint("Reply", "Mod+R", false)).toBe("Reply (Ctrl+R)");
  });
  test("разделы и строки не пустые и не повторяются", () => {
    let sections = shortcutReference();
    expect(sections.length).toBeGreaterThan(5);
    expect(new Set(sections.map(s => s.title)).size).toBe(sections.length);
    for (let section of sections) {
      expect(section.items.length).toBeGreaterThan(0);
      expect(new Set(section.items.map(i => i.label)).size).toBe(section.items.length);
      for (let item of section.items) {
        expect(item.keys.length).toBeGreaterThan(0);
      }
    }
  });
});
