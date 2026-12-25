import { UserError } from "../../util/util";
import { gt } from "../../../l10n/l10n";

/**
 * Minimal ZIP reader
 * Reads one named entry from a ZIP archive in memory, or lists the entries.
 * Supports STORE (0) and DEFLATE (8).
 * Uses the browser's native DecompressionStream; no library dependency.
 */

/** Сколько данных можно распаковать из одного архива: защита от «zip-бомб»,
 * где килобайты превращаются в гигабайты */
export const kMaxUnpackedBytes = 150 * 1024 * 1024;
const unpackedBytes = new WeakMap<ArrayBuffer, number>();

const kUTF8Flag = 0x0800;
const kEncryptedFlag = 0x0001;

export interface ZipEntry {
  name: string;
  /** Размер после распаковки, как он указан в архиве */
  size: number;
  modified: Date | null;
  isDirectory: boolean;
  isEncrypted: boolean;
}

interface RawZipEntry {
  nameBytes: Uint8Array;
  flags: number;
  method: number;
  time: number;
  date: number;
  compSize: number;
  size: number;
  localOff: number;
}

/** Walk the Central Directory */
function* zipDirectory(buffer: ArrayBuffer): Generator<RawZipEntry> {
  let view = new DataView(buffer);
  let u8 = new Uint8Array(buffer);

  // Find End of Central Directory record (signature PK\x05\x06). Comment may be up to 65535 bytes.
  let eocd = -1;
  let searchEnd = Math.max(0, buffer.byteLength - 65557);
  for (let i = buffer.byteLength - 22; i >= searchEnd; i--) {
    if (view.getUint32(i, true) == 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("Not a ZIP file");
  }
  let cdSize = view.getUint32(eocd + 12, true);
  let cdOff = view.getUint32(eocd + 16, true);

  // Entries (signature PK\x01\x02).
  let p = cdOff;
  while (p < cdOff + cdSize) {
    if (view.getUint32(p, true) != 0x02014b50) {
      break;
    }
    let nameLen = view.getUint16(p + 28, true);
    let extraLen = view.getUint16(p + 30, true);
    let commentLen = view.getUint16(p + 32, true);
    yield {
      nameBytes: u8.subarray(p + 46, p + 46 + nameLen),
      flags: view.getUint16(p + 8, true),
      method: view.getUint16(p + 10, true),
      time: view.getUint16(p + 12, true),
      date: view.getUint16(p + 14, true),
      compSize: view.getUint32(p + 20, true),
      size: view.getUint32(p + 24, true),
      localOff: view.getUint32(p + 42, true),
    };
    p += 46 + nameLen + extraLen + commentLen;
  }
}

export async function readZipEntry(buffer: ArrayBuffer, fileName: string): Promise<string> {
  return new TextDecoder().decode(await readZipEntryBytes(buffer, fileName));
}

export async function readZipEntryBytes(buffer: ArrayBuffer, fileName: string): Promise<Uint8Array> {
  let view = new DataView(buffer);
  let dec = new TextDecoder();
  for (let entry of zipDirectory(buffer)) {
    if (dec.decode(entry.nameBytes) != fileName) {
      continue;
    }
    // Local header has its own name/extra lengths; data starts after them.
    let lhNameLen = view.getUint16(entry.localOff + 26, true);
    let lhExtraLen = view.getUint16(entry.localOff + 28, true);
    let dataStart = entry.localOff + 30 + lhNameLen + lhExtraLen;
    let comp = new Uint8Array(buffer).subarray(dataStart, dataStart + entry.compSize);
    if (entry.method == 0) {
      return comp;
    } else if (entry.method == 8) {
      return await inflate(buffer, comp);
    } else {
      throw new Error("Unsupported ZIP compression method: " + entry.method);
    }
  }
  throw new Error("Entry not found in archive: " + fileName);
}

/** Размеру из заголовка не верим: считаем то, что распаковалось на самом деле, и вовремя останавливаемся */
async function inflate(archive: ArrayBuffer, compressed: Uint8Array): Promise<Uint8Array> {
  let reader = new Blob([compressed as Uint8Array<ArrayBuffer>]).stream()
    .pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  let parts: Uint8Array[] = [];
  let length = 0;
  while (true) {
    let { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
    length += value.length;
    let total = (unpackedBytes.get(archive) ?? 0) + value.length;
    unpackedBytes.set(archive, total);
    if (total > kMaxUnpackedBytes) {
      void reader.cancel().catch(() => undefined);
      throw new UserError(gt`This file is too large to preview.`);
    }
  }
  let result = new Uint8Array(length);
  let pos = 0;
  for (let part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}

/** Список файлов архива. Ничего не распаковывает.
 * @param max Не больше стольких записей */
export function listZipEntries(buffer: ArrayBuffer, max: number): { entries: ZipEntry[], truncated: boolean } {
  let entries: ZipEntry[] = [];
  for (let raw of zipDirectory(buffer)) {
    if (entries.length >= max) {
      return { entries, truncated: true };
    }
    let name = decodeName(raw);
    entries.push({
      name,
      size: raw.size,
      modified: dosDate(raw.date, raw.time),
      isDirectory: name.endsWith("/"),
      isEncrypted: !!(raw.flags & kEncryptedFlag),
    });
  }
  return { entries, truncated: false };
}

/** Без отметки UTF-8 имена пишут в кодировке DOS; у русской Windows это CP866 */
function decodeName(raw: RawZipEntry): string {
  try {
    return new TextDecoder("utf-8", { fatal: !(raw.flags & kUTF8Flag) }).decode(raw.nameBytes);
  } catch {
    return new TextDecoder("ibm866").decode(raw.nameBytes);
  }
}

function dosDate(date: number, time: number): Date | null {
  let month = (date >> 5) & 0x0F;
  let day = date & 0x1F;
  if (!month || !day) {
    return null;
  }
  return new Date(1980 + (date >> 9), month - 1, day, time >> 11, (time >> 5) & 0x3F, (time & 0x1F) * 2);
}
