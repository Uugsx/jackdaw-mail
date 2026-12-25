import { openCompoundFile, type CompoundEntry } from "./CompoundFile";
import { codePageName } from "./MSExcelBinary";

/** Письмо Outlook (.msg): поля и тело для предпросмотра. Вложения только перечисляются. */
export interface OutlookMessage {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: Date | null;
  html: Uint8Array | string | null;
  text: string | null;
  rtf: Uint8Array | null;
  attachments: string[];
}

const kTypeUnicode = "001F";
const kTypeString8 = "001E";
const kTypeBinary = "0102";
const kRootHeaderSize = 32;
/** Предел для распаковки RTF: размер в заголовке задаёт отправитель */
const kMaxRTFBytes = 25 * 1024 * 1024;

export function parseOutlookMessage(bytes: Uint8Array): OutlookMessage {
  let file = openCompoundFile(bytes);
  let root = file?.entries[0];
  let items = root ? file.children(root) : [];
  let properties = items.find(entry => entry.name == "__properties_version1.0");
  if (!properties) {
    throw new Error("Not an Outlook message");
  }
  let fixed = readFixedProperties(file.read(properties));
  let codePage = codePageName(Number(fixed.get(0x3FFD0003) ?? 1252n) & 0xFFFF);
  let binary = (entries: CompoundEntry[], tag: string, type = kTypeBinary): Uint8Array | null => {
    let entry = entries.find(e => e.type == 2 && e.name.toUpperCase() == `__SUBSTG1.0_${tag}${type}`);
    return entry ? file.read(entry) : null;
  };
  let string = (entries: CompoundEntry[], tag: string): string | null => {
    let unicode = binary(entries, tag, kTypeUnicode);
    let ansi = unicode ? null : binary(entries, tag, kTypeString8);
    return unicode ? new TextDecoder("utf-16le").decode(unicode).replace(/\0+$/, "")
      : ansi ? new TextDecoder(codePage).decode(ansi).replace(/\0+$/, "") : null;
  };

  let name = string(items, "0C1A") ?? string(items, "0042") ?? "";
  // У писем внутри Exchange в 0C1F лежит внутренний адрес X.500, а обычный: в 5D01
  let address = [string(items, "5D01"), string(items, "0C1F")].find(value => value?.includes("@")) ?? "";
  let time = fixed.get(0x00390040) ?? fixed.get(0x0E060040);
  let compressedRTF = binary(items, "1009");
  return {
    subject: string(items, "0037") ?? "",
    from: address && address != name ? `${name} <${address}>`.trim() : name,
    to: string(items, "0E04") ?? "",
    cc: string(items, "0E03") ?? "",
    date: time ? fileTime(time) : null,
    html: binary(items, "1013") ?? string(items, "1013"),
    text: string(items, "1000"),
    rtf: compressedRTF ? decompressRTF(compressedRTF) : null,
    attachments: items.filter(entry => entry.type == 1 && entry.name.startsWith("__attach_version1.0_"))
      .map(entry => {
        let parts = file.children(entry);
        return string(parts, "3707") ?? string(parts, "3704") ?? string(parts, "3001") ?? "";
      }).filter(Boolean),
  };
}

/** Свойства постоянного размера: числа и даты */
function readFixedProperties(data: Uint8Array): Map<number, bigint> {
  let view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let result = new Map<number, bigint>();
  for (let pos = kRootHeaderSize; pos + 16 <= data.length; pos += 16) {
    result.set(view.getUint32(pos, true), view.getBigUint64(pos + 8, true));
  }
  return result;
}

/** FILETIME: сотни наносекунд с 1601 года */
function fileTime(value: bigint): Date | null {
  let date = new Date(Number(value / 10000n) - 11644473600000);
  return value && !isNaN(date.getTime()) ? date : null;
}

const kRTFDictionary = "{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript " +
  "\\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par " +
  "\\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx";

/** Сжатие RTF в письмах Outlook (LZFu, [MS-OXRTFCP]) */
export function decompressRTF(data: Uint8Array): Uint8Array | null {
  if (data.length < 16) {
    return null;
  }
  let view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let rawSize = view.getUint32(4, true);
  let type = view.getUint32(8, true);
  if (type == 0x414C454D) { // MELA: без сжатия
    return data.subarray(16, 16 + rawSize);
  }
  if (type != 0x75465A4C || rawSize > kMaxRTFBytes) { // LZFu
    return null;
  }
  let window = new Uint8Array(4096);
  for (let i = 0; i < kRTFDictionary.length; i++) {
    window[i] = kRTFDictionary.charCodeAt(i);
  }
  let writePos = kRTFDictionary.length;
  let out = new Uint8Array(rawSize);
  let length = 0;
  let put = (byte: number) => {
    window[writePos] = byte;
    writePos = (writePos + 1) % 4096;
    if (length < rawSize) {
      out[length++] = byte;
    }
  };
  let pos = 16;
  while (pos < data.length && length < rawSize) {
    let control = data[pos++];
    for (let bit = 0; bit < 8 && pos < data.length; bit++) {
      if (!(control & (1 << bit))) {
        put(data[pos++]);
        continue;
      }
      let token = (data[pos] << 8) | (data[pos + 1] ?? 0);
      pos += 2;
      let offset = token >> 4;
      if (offset == writePos) {
        return out.subarray(0, length); // конец данных
      }
      for (let i = 0; i < (token & 0x0F) + 2; i++) {
        put(window[(offset + i) % 4096]);
      }
    }
  }
  return out.subarray(0, length);
}
