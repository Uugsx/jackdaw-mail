import { describe, expect, test } from "vitest";


import { kMacClipboardScript, kWindowsClipboardScript, safeClipboardFilename } from "../../../desktop/backend/clipboardScripts";

describe("clipboardFile: имя файла и помощники буфера", () => {
  test("имя без каталогов и запрещённых символов", () => {
    expect(safeClipboardFilename("../../etc/passwd")).toBe("passwd");
    expect(safeClipboardFilename("Re: report?.eml")).toBe("Re report .eml");
    expect(safeClipboardFilename("")).toBe("file");
    expect(safeClipboardFilename("a".repeat(300)).length).toBeLessThanOrEqual(150);
  });
  test("путь и текст не вставляются в текст скриптов", () => {
    expect(kMacClipboardScript).toContain("argv[0]");
    expect(kMacClipboardScript).toContain("argv[1]");
    expect(kWindowsClipboardScript).toContain("$env:JACKDAW_CLIPBOARD_FILE");
    expect(kWindowsClipboardScript).toContain("$env:JACKDAW_CLIPBOARD_TEXT");
  });
});
