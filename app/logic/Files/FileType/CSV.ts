import { kMaxColumns, kMaxRows } from "./MSExcel";

const kDelimiters = [";", ",", "\t", "|"];
const kSampleLines = 20;

export interface CSVTable {
  rows: string[][];
  /** Показаны не все строки или столбцы */
  truncated: boolean;
}

/** Таблица из CSV или TSV. null, если столбец всего один: такой файл понятнее показать текстом.
 * @param delimiter Разделитель, если известен; иначе определяется по первым строкам */
export function parseCSV(text: string, delimiter?: string): CSVTable | null {
  // Excel пишет разделитель первой строкой: «sep=;»
  let header = /^sep=(.)\r?\n/i.exec(text);
  if (header) {
    delimiter = header[1];
    text = text.slice(header[0].length);
  }
  delimiter ??= guessDelimiter(text);
  let rows: string[][] = [];
  let row: string[] = [];
  let truncated = false;
  let pos = 0;
  while (pos < text.length) {
    let value: string;
    if (text[pos] == '"') {
      let end = pos + 1;
      while (end < text.length && !(text[end] == '"' && text[end + 1] != '"')) {
        end += text[end] == '"' ? 2 : 1;
      }
      value = text.slice(pos + 1, end).replace(/""/g, '"');
      pos = end + 1;
      let rest = endOfValue(text, pos, delimiter);
      value += text.slice(pos, rest);
      pos = rest;
    } else {
      let end = endOfValue(text, pos, delimiter);
      value = text.slice(pos, end);
      pos = end;
    }
    if (row.length < kMaxColumns) {
      row.push(value);
    } else {
      truncated = true;
    }
    if (text[pos] == delimiter) {
      pos++;
      if (pos < text.length) {
        continue;
      }
      row.push("");
    }
    pos += text[pos] == "\r" && text[pos + 1] == "\n" ? 2 : 1;
    rows.push(row);
    row = [];
    if (rows.length == kMaxRows && text.slice(pos, pos + 1000).trim()) {
      truncated = true;
      break;
    }
  }
  return rows.some(cells => cells.length > 1) ? { rows, truncated } : null;
}

function endOfValue(text: string, pos: number, delimiter: string): number {
  while (pos < text.length && text[pos] != delimiter && text[pos] != "\n" && text[pos] != "\r") {
    pos++;
  }
  return pos;
}

/** Разделитель, который чаще всего встречается одинаковое число раз в строке */
function guessDelimiter(text: string): string {
  let lines = text.slice(0, 64 * 1024).replace(/"(?:[^"]|"")*"/g, "").split(/\r?\n/).filter(line => line.trim())
    .slice(0, kSampleLines);
  let best = ",";
  let bestScore = 0;
  for (let delimiter of kDelimiters) {
    let counts = lines.map(line => line.split(delimiter).length - 1);
    let typical = counts[0] ?? 0;
    let score = typical ? counts.filter(count => count == typical).length : 0;
    if (score > bestScore) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}
