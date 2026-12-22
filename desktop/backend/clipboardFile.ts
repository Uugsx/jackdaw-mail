import { clipboard } from "electron";
import { execFile } from "node:child_process";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { kMacClipboardScript, kWindowsClipboardScript, safeClipboardFilename } from "./clipboardScripts";

const execFileAsync = promisify(execFile);
const kClipboardHelperTimeoutMs = 10_000;
const kClipboardDirName = "jackdaw-mail-clipboard";
/** Файлы для буфера живут сутки: вставить можно и позже, но копить их не нужно */
const kClipboardFileMaxAgeMs = 24 * 60 * 60 * 1000;

/** Прежняя запись только файла средствами Electron: запасной путь, если системный помощник не сработал */
function writeFileOnlyWithElectron(filePath: string): void {
  if (process.platform == "win32") {
    // CF_HDROP: Электрон такой формат не пишет, но Проводник понимает FileNameW как один файл
    clipboard.writeBuffer("FileNameW", Buffer.from(filePath + "\0", "ucs2"));
  } else if (process.platform == "darwin") {
    clipboard.writeBuffer("public.file-url", Buffer.from(pathToFileURL(filePath).href));
  } else {
    clipboard.writeBuffer("text/uri-list", Buffer.from(pathToFileURL(filePath).href + "\r\n"));
  }
}

/**
 * Кладёт в системный буфер файл (вставка в Finder, Проводник, письмо) и, если задан, текст для вставки
 * в текстовые поля. Оба формата в одной записи буфера.
 */
export async function writeFileAndTextToClipboard(filePath: string, text = ""): Promise<void> {
  if (!path.isAbsolute(filePath)) {
    throw new Error("File path must be absolute");
  }
  try {
    if (process.platform == "darwin") {
      await execFileAsync("osascript", ["-l", "JavaScript", "-e", kMacClipboardScript, filePath, text],
        { timeout: kClipboardHelperTimeoutMs });
      return;
    }
    if (process.platform == "win32") {
      await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-Command", kWindowsClipboardScript], {
        timeout: kClipboardHelperTimeoutMs,
        windowsHide: true,
        env: { ...process.env, JACKDAW_CLIPBOARD_FILE: filePath, JACKDAW_CLIPBOARD_TEXT: text },
      });
      return;
    }
  } catch (ex) {
    console.warn("Clipboard helper failed, copying the file only", ex);
  }
  writeFileOnlyWithElectron(filePath);
}

/** Сохраняет содержимое во временный файл для буфера и удаляет такие файлы старше суток */
export async function writeClipboardTempFile(filename: string, contents: Uint8Array): Promise<string> {
  let root = path.join(os.tmpdir(), kClipboardDirName);
  await removeOldClipboardFiles(root);
  let dir = path.join(root, crypto.randomUUID());
  await fsPromises.mkdir(dir, { recursive: true, mode: 0o700 });
  let filePath = path.join(dir, safeClipboardFilename(filename));
  await fsPromises.writeFile(filePath, contents, { mode: 0o600 });
  return filePath;
}

async function removeOldClipboardFiles(root: string): Promise<void> {
  let entries: string[];
  try {
    entries = await fsPromises.readdir(root);
  } catch {
    return;
  }
  let now = Date.now();
  for (let entry of entries) {
    let dir = path.join(root, entry);
    try {
      let stat = await fsPromises.stat(dir);
      if (now - stat.mtimeMs > kClipboardFileMaxAgeMs) {
        await fsPromises.rm(dir, { recursive: true, force: true });
      }
    } catch {
      // Файл уже удалён другим окном: ничего не делаем
    }
  }
}

/** Письмо или файл из программы: временный файл с этим именем и текст для вставки в текст */
export async function writeContentsAndTextToClipboard(filename: string, contents: Uint8Array, text = ""): Promise<void> {
  let filePath = await writeClipboardTempFile(filename, contents);
  await writeFileAndTextToClipboard(filePath, text);
}
