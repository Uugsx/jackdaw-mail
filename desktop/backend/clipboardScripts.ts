import path from "node:path";

/** Тексты системных помощников буфера и имя временного файла: без Electron, чтобы проверять тестами */

/**
 * macOS: один элемент буфера с адресом файла и текстом. Electron пишет каждый формат отдельной записью,
 * и вторая запись стирает первую, поэтому идём через AppKit (JavaScript for Automation).
 * Путь и текст передаются аргументами, не вставляются в текст скрипта.
 */
export const kMacClipboardScript = `ObjC.import("AppKit");
function run(argv) {
  var item = $.NSPasteboardItem.alloc.init;
  item.setStringForType($.NSURL.fileURLWithPath(argv[0]).absoluteString, "public.file-url");
  if (argv[1]) {
    item.setStringForType(argv[1], "public.utf8-plain-text");
  }
  var pasteboard = $.NSPasteboard.generalPasteboard;
  pasteboard.clearContents;
  if (!pasteboard.writeObjects($.NSArray.arrayWithObject(item))) {
    throw new Error("NSPasteboard writeObjects failed");
  }
}`;

/** Windows: файл (CF_HDROP) и текст в одном DataObject. Значения приходят из переменных окружения. */
export const kWindowsClipboardScript = [
  "Add-Type -AssemblyName System.Windows.Forms",
  "$files = New-Object System.Collections.Specialized.StringCollection",
  "[void]$files.Add($env:JACKDAW_CLIPBOARD_FILE)",
  "$data = New-Object System.Windows.Forms.DataObject",
  "$data.SetFileDropList($files)",
  "if ($env:JACKDAW_CLIPBOARD_TEXT) { $data.SetText($env:JACKDAW_CLIPBOARD_TEXT) }",
  "[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)",
].join("; ");

/** Имя файла без каталогов и запрещённых в Windows и macOS символов */
export function safeClipboardFilename(name: string): string {
  let base = path.basename(String(name || "file")).replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim();
  return base.slice(0, 150) || "file";
}
