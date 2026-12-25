const kIndent = "  ";
/** Глубже отступ не растёт: у намеренно вложенного файла он занял бы гигабайты */
const kMaxIndent = 40;

/** JSON с отступами или null, если это не JSON. Значения переписываются из файла буквально:
 * `JSON.stringify` испортил бы длинные числа и выбросил повторяющиеся ключи. */
export function formatJSON(text: string): string | null {
  try {
    JSON.parse(text);
  } catch {
    return null;
  }
  let out: string[] = [];
  let level = 0;
  let newline = () => "\n" + kIndent.repeat(Math.min(level, kMaxIndent));
  // Текст уже проверен, поэтому лексем только эти: строка, скобки, запятая, двоеточие, число или слово
  let tokens = text.match(/"[^"\\]*(?:\\.[^"\\]*)*"|[[\]{},:]|[^\s[\]{},:"]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i];
    if (token == "{" || token == "[") {
      if (tokens[i + 1] == "}" || tokens[i + 1] == "]") {
        out.push(token + tokens[++i]);
      } else {
        level++;
        out.push(token + newline());
      }
    } else if (token == "}" || token == "]") {
      level--;
      out.push(newline() + token);
    } else if (token == ",") {
      out.push("," + newline());
    } else {
      out.push(token == ":" ? ": " : token);
    }
  }
  return out.join("");
}
