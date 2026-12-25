/**
 * Отступы в XML для предпросмотра.
 *
 * Документ намеренно не разбирается настоящим XML-парсером: текст только режется на теги.
 * Поэтому DTD не читается, сущности (внешние и вложенные, «billion laughs») не раскрываются
 * и показываются как написаны, а всё содержимое файла остаётся на месте.
 */

const kIndent = "  ";
/** Глубже отступ не растёт: у намеренно вложенного файла он занял бы гигабайты */
const kMaxIndent = 40;

interface XMLNode {
  start: number;
  /** Конец открывающего тега */
  openEnd: number;
  /** Начало закрывающего тега */
  closeStart: number;
  end: number;
  name: string | null;
  children: XMLNode[];
  hasText: boolean;
  preserve: boolean;
}

/** XML с отступами или null, если теги не закрыты или перепутаны */
export function formatXML(text: string): string | null {
  let root = parse(text);
  return root ? render(text, root) : null;
}

function newNode(start: number, end: number, name: string | null = null): XMLNode {
  return { start, openEnd: end, closeStart: end, end, name, children: [], hasText: false, preserve: false };
}

function parse(text: string): XMLNode | null {
  let root = newNode(0, 0);
  let stack = [root];
  let elements = 0;
  let pos = 0;
  while (pos < text.length) {
    let parent = stack[stack.length - 1];
    let next = text.indexOf("<", pos);
    let chars = text.slice(pos, next < 0 ? text.length : next);
    if (chars.trim()) {
      if (parent == root) {
        return null; // текст вне корневого элемента
      }
      parent.hasText = true;
    }
    if (next < 0) {
      break;
    }
    let end: number;
    if (text.startsWith("<!--", next)) {
      end = endAfter(text, "-->", next + 4);
      parent.children.push(newNode(next, end));
    } else if (text.startsWith("<![CDATA[", next)) {
      end = endAfter(text, "]]>", next + 9);
      parent.hasText = true;
    } else if (text.startsWith("<?", next)) {
      end = endAfter(text, "?>", next + 2);
      parent.children.push(newNode(next, end));
    } else if (text.startsWith("<!", next)) {
      end = endOfTag(text, next + 2, true);
      parent.children.push(newNode(next, end));
    } else if (text.startsWith("</", next)) {
      end = endOfTag(text, next + 2);
      if (end < 0 || parent == root || text.slice(next + 2, end - 1).trim() != parent.name) {
        return null;
      }
      parent.closeStart = next;
      parent.end = end;
      stack.pop();
    } else {
      end = endOfTag(text, next + 1);
      let name = /^[^\s/>]+/.exec(text.slice(next + 1, Math.min(next + 1025, Math.max(end, next + 1))))?.[0];
      if (end < 0 || !name || !/^[\p{L}_:]/u.test(name)) {
        return null;
      }
      let node = newNode(next, end, name);
      parent.children.push(node);
      elements++;
      if (text[end - 2] != "/") {
        node.preserve = /\sxml:space\s*=\s*["']preserve["']/.test(text.slice(next, end));
        stack.push(node);
      }
    }
    if (end < 0) {
      return null;
    }
    pos = end;
  }
  return stack.length == 1 && elements ? root : null;
}

function endAfter(text: string, marker: string, from: number): number {
  let pos = text.indexOf(marker, from);
  return pos < 0 ? -1 : pos + marker.length;
}

/** Позиция после `>`; `>` внутри кавычек и внутри [ ] у DOCTYPE тег не закрывает */
function endOfTag(text: string, from: number, brackets = false): number {
  let quote = "";
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    let char = text[i];
    if (quote) {
      if (char == quote) {
        quote = "";
      }
    } else if (char == '"' || char == "'") {
      quote = char;
    } else if (brackets && text.startsWith("<!--", i)) {
      i = endAfter(text, "-->", i + 4) - 1;
      if (i < 0) {
        return -1;
      }
    } else if (brackets && char == "[") {
      depth++;
    } else if (brackets && char == "]") {
      depth--;
    } else if (char == ">" && depth <= 0) {
      return i + 1;
    } else if (char == "<" && !brackets) {
      return -1;
    }
  }
  return -1;
}

/** Без рекурсии: вложенность файла задаёт отправитель */
function render(text: string, root: XMLNode): string {
  let lines: string[] = [];
  let todo: { node: XMLNode, level: number, closing: boolean }[] =
    root.children.map(node => ({ node, level: 0, closing: false })).reverse();
  while (todo.length) {
    let { node, level, closing } = todo.pop();
    let indent = kIndent.repeat(Math.min(level, kMaxIndent));
    if (closing) {
      lines.push(indent + text.slice(node.closeStart, node.end));
    } else if (!node.children.length || node.hasText || node.preserve) {
      // Только текст или текст вперемешку с тегами: пробелы здесь значимы, оставляем как есть
      let isBlank = node.name && !node.hasText && !node.preserve && !node.children.length;
      lines.push(indent + (isBlank
        ? text.slice(node.start, node.openEnd) + text.slice(node.closeStart, node.end)
        : text.slice(node.start, node.end)));
    } else {
      lines.push(indent + text.slice(node.start, node.openEnd));
      todo.push({ node, level, closing: true });
      for (let i = node.children.length - 1; i >= 0; i--) {
        todo.push({ node: node.children[i], level: level + 1, closing: false });
      }
    }
  }
  return lines.join("\n");
}
