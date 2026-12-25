import { openCompoundFile } from "./CompoundFile";
import { escapeHTML } from "./htmlHelper";
import { UserError } from "../../util/util";
import { gt } from "../../../l10n/l10n";

/**
 * Предпросмотр старого формата Word (.doc, Word 97–2003): только текст основного документа.
 * Макросы и внедрённые объекты не читаются.
 */
const kWordSignature = 0xA5EC;
/** Word 97; в более старых файлах другая структура */
const kMinVersion = 0x00C1;
const kEncryptedFlag = 0x0100;
const kTable1Flag = 0x0200;

export function docToHTML(bytes: Uint8Array): string {
  let file = openCompoundFile(bytes);
  let root = file?.entries[0];
  let streams = root ? file.children(root) : [];
  let stream = (name: string) => {
    let entry = streams.find(e => e.type == 2 && e.name == name);
    return entry ? file.read(entry) : null;
  };
  let main = stream("WordDocument");
  if (!main || main.length < 0x1AA) {
    throw new Error("Not a Word 97–2003 document");
  }
  let header = new DataView(main.buffer, main.byteOffset, main.byteLength);
  if (header.getUint16(0, true) != kWordSignature || header.getUint16(2, true) < kMinVersion) {
    throw new Error("Not a Word 97–2003 document");
  }
  let flags = header.getUint16(0x0A, true);
  if (flags & kEncryptedFlag) {
    throw new UserError(gt`This file is password-protected.`);
  }
  let table = stream(flags & kTable1Flag ? "1Table" : "0Table");
  if (!table) {
    throw new Error("Table stream is missing");
  }
  let length = header.getInt32(0x4C, true); // ccpText: символов в основном тексте
  let text = readPieces(main, table, header.getUint32(0x1A2, true), header.getUint32(0x1A6, true), length);
  return textToHTML(text);
}

/** Текст хранится кусками: таблица кусков (CLX) говорит, где каждый и в какой он кодировке */
function readPieces(main: Uint8Array, table: Uint8Array, clxStart: number, clxSize: number, length: number): string {
  let view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let pos = clxStart;
  let end = clxStart + clxSize;
  while (pos < end && table[pos] == 1) { // Prc: настройки форматирования
    pos += 3 + view.getUint16(pos + 1, true);
  }
  if (table[pos] != 2) {
    throw new Error("Piece table is missing");
  }
  let size = view.getUint32(pos + 1, true);
  pos += 5;
  let count = Math.floor((size - 4) / 12);
  let text: string[] = [];
  let total = 0;
  for (let i = 0; i < count && total < length; i++) {
    let chars = view.getUint32(pos + (i + 1) * 4, true) - view.getUint32(pos + i * 4, true);
    let offset = view.getUint32(pos + (count + 1) * 4 + i * 8 + 2, true);
    let isCompressed = !!(offset & 0x40000000);
    chars = Math.min(chars, length - total);
    if (chars <= 0) {
      break;
    }
    offset &= 0x3FFFFFFF;
    text.push(isCompressed
      ? new TextDecoder("windows-1252").decode(main.subarray(offset / 2, offset / 2 + chars))
      : new TextDecoder("utf-16le").decode(main.subarray(offset, offset + chars * 2)));
    total += chars;
  }
  return text.join("");
}

function textToHTML(text: string): string {
  text = removeFieldCodes(text)
    .replace(/\x07\x07/g, "\r") // конец строки таблицы
    .replace(/\x07/g, "\t") // конец ячейки
    .replace(/\x0B/g, "\n")
    .replace(/\x0C/g, "\r") // новая страница
    .replace(/\x1E/g, "-")
    .replace(/[\x00-\x08\x0E-\x1F]/g, "");
  return text.replace(/\r+$/, "").split("\r")
    .map(paragraph => `<p>${escapeHTML(paragraph).replace(/\n/g, "<br>") || "<br>"}</p>`).join("");
}

/** Поле: \x13 код \x14 результат \x15. Показываем только результат. */
function removeFieldCodes(text: string): string {
  let out: string[] = [];
  let inCode: boolean[] = [];
  let from = 0;
  let flush = (to: number) => {
    if (!inCode.includes(true)) {
      out.push(text.slice(from, to));
    }
    from = to + 1;
  };
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code == 0x13) {
      flush(i);
      inCode.push(true);
    } else if (code == 0x14 && inCode.length) {
      flush(i);
      inCode[inCode.length - 1] = false;
    } else if (code == 0x15 && inCode.length) {
      flush(i);
      inCode.pop();
    }
  }
  flush(text.length);
  return out.join("");
}
