import { escapeHTML } from "./htmlHelper";

/**
 * Предпросмотр RTF: текст, абзацы, жирный, курсив, подчёркивание и простые таблицы.
 * Картинки, внедрённые объекты и поля не читаются и не выполняются.
 */

/** Группы, в которых нет текста документа */
const kSkippedGroups = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "headerl", "headerr", "headerf",
  "footer", "footerl", "footerr", "footerf", "fldinst", "listtable", "listoverridetable", "rsidtbl", "xmlnstbl",
  "themedata", "colorschememapping", "datastore", "latentstyles", "generator", "nonshppict", "bkmkstart", "bkmkend",
]);

const kSymbols: Record<string, string> = {
  "tab": "\t", "line": "\n", "lquote": "‘", "rquote": "’", "ldblquote": "“", "rdblquote": "”",
  "bullet": "•", "endash": "–", "emdash": "\u2014", "emspace": " ", "enspace": " ",
};

/** Набор символов шрифта (\fcharset) → кодировка */
const kCharsets: Record<number, string> = {
  77: "macintosh", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254",
  163: "windows-1258", 177: "windows-1255", 178: "windows-1256", 186: "windows-1257", 204: "windows-1251",
  222: "windows-874", 238: "windows-1250",
};

interface RTFState {
  skip: boolean;
  fontTable: boolean;
  hidden: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  font: number;
  /** Сколько символов замены следует за \u */
  unicodeSkip: number;
}

export function isRTF(bytes: Uint8Array): boolean {
  return bytes[0] == 0x7B && bytes[1] == 0x5C && bytes[2] == 0x72 && bytes[3] == 0x74 && bytes[4] == 0x66;
}

export function rtfToHTML(bytes: Uint8Array): string {
  if (!isRTF(bytes)) {
    throw new Error("Not an RTF document");
  }
  let state: RTFState = {
    skip: false, fontTable: false, hidden: false, bold: false, italic: false, underline: false, strike: false,
    font: 0, unicodeSkip: 1,
  };
  let stack: RTFState[] = [];
  let ansi = "windows-1252";
  let fonts = new Map<number, string>();
  let westernFonts = new Set<number>();
  let blocks: string[] = [];
  let paragraph = "";
  let text = "";
  let pendingBytes: number[] = [];
  let toSkip = 0; // осталось пропустить символов замены после \u
  let inTable = false;
  let cell: string[] = [];
  let row: string[] = [];
  let table: string[] = [];

  function flushBytes() {
    if (pendingBytes.length) {
      // Набор 0: западная кодировка, но многие программы ставят его и русскому тексту.
      // Буквы (от 0xC0) читаем в кодировке документа, знаки вроде €: в западной.
      let isWestern = westernFonts.has(state.font) && pendingBytes.every(byte => byte < 0xC0);
      text += decode(new Uint8Array(pendingBytes), isWestern ? "windows-1252" : fonts.get(state.font) ?? ansi);
      pendingBytes = [];
    }
  }
  function flushText() {
    flushBytes();
    if (!text) {
      return;
    }
    let html = escapeHTML(text).replace(/\n/g, "<br>");
    for (let [on, tag] of [[state.bold, "b"], [state.italic, "i"], [state.underline, "u"], [state.strike, "s"]] as [boolean, string][]) {
      html = on ? `<${tag}>${html}</${tag}>` : html;
    }
    paragraph += html;
    text = "";
  }
  function endTable() {
    if (table.length) {
      blocks.push(`<table>${table.join("")}</table>`);
      table = [];
    }
  }
  function endParagraph() {
    flushText();
    if (inTable) {
      cell.push(paragraph);
    } else {
      endTable();
      blocks.push(`<p>${paragraph || "<br>"}</p>`);
    }
    paragraph = "";
  }
  function endCell() {
    flushText();
    row.push(`<td>${[...cell, paragraph].join("<br>")}</td>`);
    cell = [];
    paragraph = "";
  }
  function addByte(byte: number) {
    if (toSkip > 0) {
      toSkip--;
    } else if (!state.skip && !state.hidden) {
      pendingBytes.push(byte);
    }
  }
  function addText(chars: string) {
    if (!state.skip && !state.hidden) {
      flushBytes();
      text += chars;
    }
  }

  function control(word: string, param: number | null) {
    if (state.fontTable) {
      if (word == "f") {
        state.font = param ?? 0;
      } else if (word == "fcharset" && kCharsets[param]) {
        fonts.set(state.font, kCharsets[param]);
      } else if (word == "fcharset" && param == 0) {
        westernFonts.add(state.font);
      }
      return;
    }
    if (word == "u") {
      addText(String.fromCharCode((param ?? 0) & 0xFFFF));
      toSkip = state.unicodeSkip;
      return;
    }
    if (word == "uc") {
      state.unicodeSkip = Math.max(0, param ?? 1);
      return;
    }
    if (word == "ansicpg") {
      ansi = param == 65001 ? "utf-8" : param == 866 ? "ibm866" : param == 932 ? "shift_jis" : param == 936 ? "gbk" :
        param == 949 ? "euc-kr" : param == 950 ? "big5" : param == 10007 ? "x-mac-cyrillic" : `windows-${param}`;
      return;
    }
    if (state.skip) {
      return;
    }
    if (kSymbols[word]) {
      addText(kSymbols[word]);
      return;
    }
    switch (word) {
      case "par": case "sect": case "page": return endParagraph();
      case "cell": case "nestcell": return endCell();
      case "row": case "nestrow":
        if (row.length) {
          table.push(`<tr>${row.join("")}</tr>`);
          row = [];
        }
        return;
      case "intbl": inTable = true; return;
      case "pard": inTable = false; return;
      case "f": flushText(); state.font = param ?? 0; return;
      case "v": flushText(); state.hidden = param != 0; return;
      case "b": flushText(); state.bold = param != 0; return;
      case "i": flushText(); state.italic = param != 0; return;
      case "ul": flushText(); state.underline = param != 0; return;
      case "ulnone": flushText(); state.underline = false; return;
      case "strike": flushText(); state.strike = param != 0; return;
      case "plain":
        flushText();
        Object.assign(state, { bold: false, italic: false, underline: false, strike: false, hidden: false });
        return;
      case "htmlrtf": flushText(); state.hidden = param != 0; return; // письма Outlook: повтор HTML для RTF
    }
  }

  let pos = 0;
  let groupStart = false;
  while (pos < bytes.length) {
    let byte = bytes[pos++];
    if (byte == 0x7B) { // {
      flushText();
      toSkip = 0;
      stack.push({ ...state });
      groupStart = true;
      continue;
    }
    if (byte == 0x7D) { // }
      flushText();
      toSkip = 0;
      if (!stack.length) {
        break;
      }
      state = stack.pop();
      if (!stack.length) {
        break; // документ закончился
      }
      continue;
    }
    if (byte == 0x0D || byte == 0x0A) {
      continue;
    }
    if (byte != 0x5C) { // обычный символ
      groupStart = false;
      addByte(byte);
      continue;
    }
    let next = bytes[pos];
    if (!isLetter(next)) {
      pos++;
      if (next == 0x27) { // \'hh
        let value = parseInt(String.fromCharCode(bytes[pos], bytes[pos + 1]), 16);
        pos += 2;
        if (!isNaN(value)) {
          addByte(value);
        }
      } else if (next == 0x2A) { // \*: незнакомая группа, пропускаем целиком
        state.skip = true;
        continue; // groupStart остаётся
      } else if (next == 0x7E) {
        addText("\u00A0");
      } else if (next == 0x5F) {
        addText("-");
      } else if (next == 0x0D || next == 0x0A) {
        if (!state.skip) {
          endParagraph();
        }
      } else if (next == 0x5C || next == 0x7B || next == 0x7D) {
        addByte(next);
      }
      groupStart = false;
      continue;
    }
    let start = pos;
    while (isLetter(bytes[pos])) {
      pos++;
    }
    let word = String.fromCharCode(...bytes.subarray(start, Math.min(pos, start + 32)));
    let numberStart = pos;
    if (bytes[pos] == 0x2D) {
      pos++;
    }
    while (bytes[pos] >= 0x30 && bytes[pos] <= 0x39) {
      pos++;
    }
    let digits = String.fromCharCode(...bytes.subarray(numberStart, Math.min(pos, numberStart + 12)));
    let param = digits && digits != "-" ? parseInt(digits) : null;
    if (bytes[pos] == 0x20) {
      pos++;
    }
    if (word == "bin") {
      pos += Math.max(0, param ?? 0);
      continue;
    }
    if (groupStart && kSkippedGroups.has(word)) {
      state.skip = true;
      state.fontTable = word == "fonttbl";
    }
    groupStart = false;
    control(word, param);
  }
  flushText();
  if (row.length || cell.length) {
    endCell();
    table.push(`<tr>${row.join("")}</tr>`);
  }
  if (paragraph) {
    inTable = false;
    endParagraph();
  }
  endTable();
  return blocks.join("");
}

function isLetter(byte: number): boolean {
  return byte >= 0x61 && byte <= 0x7A || byte >= 0x41 && byte <= 0x5A;
}

function decode(bytes: Uint8Array, encoding: string): string {
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
