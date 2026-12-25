/** Кодировка текстовых вложений. Отправитель её обычно не сообщает, поэтому определяем по байтам. */

const kSampleBytes = 4096;
/** Доля пар байтов, похожих на UTF-16 (латиница и кириллица) */
const kUTF16Ratio = 0.9;

/** Текст вложения: UTF-8 (с BOM или без), UTF-16; иначе объявленная в файле кодировка,
 * а без неё однобайтовая кириллица Windows (Windows-1251).
 * @param declaredEncoding Кодировка из самого файла, например из `<?xml encoding="...">` */
export function decodeText(bytes: Uint8Array, declaredEncoding?: string | null): string {
  if (bytes[0] == 0xFF && bytes[1] == 0xFE) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes[0] == 0xFE && bytes[1] == 0xFF) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  let utf16 = guessUTF16(bytes);
  if (utf16) {
    return new TextDecoder(utf16).decode(bytes);
  }
  // Файл могли пересохранить в UTF-8 и забыть исправить объявление, поэтому сначала UTF-8.
  // ISO-2022 состоит из одних байтов ASCII и всегда похож на UTF-8.
  if (!/^iso-2022/i.test(declaredEncoding ?? "")) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // не UTF-8
    }
  }
  if (declaredEncoding && !/^utf-?(8|16)/i.test(declaredEncoding)) {
    try {
      return new TextDecoder(declaredEncoding).decode(bytes);
    } catch {
      // неизвестное имя кодировки
    }
  }
  return new TextDecoder("windows-1251").decode(bytes);
}

/** UTF-16 без BOM: старший байт почти каждой пары равен 0 (латиница) или 4 (кириллица) */
function guessUTF16(bytes: Uint8Array): "utf-16le" | "utf-16be" | null {
  let pairs = Math.floor(Math.min(bytes.length, kSampleBytes) / 2);
  if (pairs < 2 || bytes.length % 2) {
    return null;
  }
  let high = [0, 0];
  let zeros = [0, 0];
  for (let i = 0; i < pairs * 2; i++) {
    if (bytes[i] == 0 || bytes[i] == 4) {
      high[i % 2]++;
      zeros[i % 2] += bytes[i] ? 0 : 1;
    }
  }
  if (high[1] / pairs >= kUTF16Ratio && zeros[1] && high[0] / pairs < 0.5) {
    return "utf-16le";
  }
  if (high[0] / pairs >= kUTF16Ratio && zeros[0] && high[1] / pairs < 0.5) {
    return "utf-16be";
  }
  return null;
}

/** Кодировка из объявления XML или из `<meta charset>` в HTML */
export function declaredEncoding(bytes: Uint8Array): string | null {
  let start = new TextDecoder("windows-1252").decode(bytes.subarray(0, 1024));
  return /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([\w.:-]+)["']/i.exec(start)?.[1]
    ?? /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(start)?.[1]
    ?? null;
}

/** Текст XML и HTML с учётом объявленной кодировки */
export function decodeMarkup(bytes: Uint8Array): string {
  return decodeText(bytes, declaredEncoding(bytes));
}
