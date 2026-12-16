/** Native text editing helpers for the quoted message editor. */

const kMaxInvisibleSkips = 500;
const kNbsp = "\u00a0";
/** Пробельные символы, которые HTML схлопывает. Неразрывный пробел к ним не относится. */
const kCollapsibleSpace = /[ \t\r\n\f]/;

function containsNode(root: HTMLElement, node: Node | null): boolean {
  return !!node && (node === root || root.contains(node));
}

function getQuoteSelection(root: HTMLElement): Range | null {
  let selection = document.getSelection();
  if (!selection?.rangeCount) {
    return null;
  }
  let range = selection.getRangeAt(0);
  if (!containsNode(root, range.startContainer) || !containsNode(root, range.endContainer)) {
    return null;
  }
  return range.cloneRange();
}

function setQuoteSelection(range: Range): void {
  let selection = document.getSelection();
  if (!selection) {
    return;
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

function insertTextFragment(text: string): DocumentFragment {
  let fragment = document.createDocumentFragment();
  let parts = text.split(/\r\n|\r|\n/);
  parts.forEach((part, index) => {
    if (index) {
      fragment.append(document.createElement("br"));
    }
    if (part) {
      fragment.append(document.createTextNode(part));
    }
  });
  return fragment;
}

function replaceSelection(range: Range, content: Node): void {
  let lastInsertedNode = content.nodeType == Node.DOCUMENT_FRAGMENT_NODE
    ? content.lastChild
    : content;
  range.deleteContents();
  range.insertNode(content);

  if (!lastInsertedNode) {
    range.collapse(true);
    setQuoteSelection(range);
    return;
  }

  let nextRange = document.createRange();
  nextRange.setStartAfter(lastInsertedNode);
  nextRange.collapse(true);
  setQuoteSelection(nextRange);
}

function keepsSpaces(node: Node): boolean {
  let element = node.nodeType == Node.ELEMENT_NODE ? node as Element : node.parentElement;
  return !!element && (!!element.closest("pre") ||
    /^(pre|pre-wrap|break-spaces)$/.test(getComputedStyle(element).whiteSpace));
}

/** Соседний с позицией символ в той же строке; null на границе блока или у `<br>`. */
function neighbourChar(root: HTMLElement, container: Node, offset: number, backwards: boolean): string | null {
  let node: Node | null;
  if (container.nodeType == Node.TEXT_NODE) {
    let data = (container as Text).data;
    let index = backwards ? offset - 1 : offset;
    if (index >= 0 && index < data.length) {
      return data[index];
    }
    node = siblingInLine(root, container, backwards);
  } else {
    node = container.childNodes[backwards ? offset - 1 : offset] ??
      (container === root || isBlockElement(container) ? null : siblingInLine(root, container, backwards));
  }
  while (node) {
    if (node.nodeType == Node.TEXT_NODE) {
      let data = (node as Text).data;
      if (data.length) {
        return data[backwards ? data.length - 1 : 0];
      }
    } else if (node.nodeType == Node.ELEMENT_NODE) {
      if (isBlockElement(node)) {
        return null;
      }
      if ((node as Element).tagName == "IMG") {
        return "x";
      }
      let child = backwards ? node.lastChild : node.firstChild;
      if (child) {
        node = child;
        continue;
      }
    }
    node = siblingInLine(root, node, backwards);
  }
  return null;
}

function siblingInLine(root: HTMLElement, node: Node, backwards: boolean): Node | null {
  let current: Node | null = node;
  while (current && current !== root) {
    let sibling = backwards ? current.previousSibling : current.nextSibling;
    if (sibling) {
      return sibling;
    }
    current = current.parentNode;
    if (isBlockElement(current)) {
      return null;
    }
  }
  return null;
}

function isLineEdgeOrSpace(char: string | null): boolean {
  return char === null || kCollapsibleSpace.test(char);
}

/**
 * HTML не показывает пробел в конце строки и второй пробел подряд: курсор стоит на месте.
 * Как и браузер, такие пробелы вставляем неразрывными.
 */
function withVisibleSpaces(text: string, before: string | null, after: string | null): string {
  let lines = text.split(/\r\n|\r|\n/);
  return lines.map((line, lineIndex) => {
    let chars = line.split("");
    let first = lineIndex ? null : before;
    let last = lineIndex == lines.length - 1 ? after : null;
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] == " " &&
          (isLineEdgeOrSpace(i ? chars[i - 1] : first) || isLineEdgeOrSpace(i < chars.length - 1 ? chars[i + 1] : last))) {
        chars[i] = kNbsp;
      }
    }
    return chars.join("");
  }).join("\n");
}

/** Неразрывный пробел, за которым появилось слово, снова делаем обычным, чтобы строка переносилась. */
function releaseSpaceBefore(root: HTMLElement, range: Range): void {
  let text = range.startContainer as Text;
  let offset = range.startOffset;
  if (text.nodeType != Node.TEXT_NODE || !offset) {
    let node: Node | null = text.nodeType == Node.TEXT_NODE
      ? siblingInLine(root, text, true)
      : text.childNodes[offset - 1] ?? null;
    while (node && node.nodeType == Node.ELEMENT_NODE && !isBlockElement(node) && node.lastChild) {
      node = node.lastChild;
    }
    if (node?.nodeType != Node.TEXT_NODE || !(node as Text).data.length) {
      return;
    }
    text = node as Text;
    offset = text.data.length;
  }
  if (text.data[offset - 1] != kNbsp || isLineEdgeOrSpace(neighbourChar(root, text, offset - 1, true))) {
    return;
  }
  // Присваивание data сбросило бы границы Range внутри узла
  let { startContainer, startOffset } = range;
  text.replaceData(offset - 1, 1, " ");
  range.setStart(startContainer, startOffset);
  range.collapse(true);
}

function insertText(root: HTMLElement, range: Range, text: string): void {
  range.deleteContents();
  range.collapse(true);
  if (!keepsSpaces(range.startContainer)) {
    dropInvisibleSpaces(root, range);
    if (!kCollapsibleSpace.test(text[0])) {
      releaseSpaceBefore(root, range);
    }
    text = withVisibleSpaces(text,
      neighbourChar(root, range.startContainer, range.startOffset, true),
      neighbourChar(root, range.startContainer, range.startOffset, false));
  }
  replaceSelection(range, insertTextFragment(text));
}

type CharPosition = { text: Text; index: number };

/** Ближайший текстовый символ в той же строке, в том числе в соседних текстовых узлах и span. */
function charPosition(root: HTMLElement, container: Node, offset: number, backwards: boolean): CharPosition | null {
  let node: Node | null;
  if (container.nodeType == Node.TEXT_NODE) {
    let index = backwards ? offset - 1 : offset;
    if (index >= 0 && index < (container as Text).data.length) {
      return { text: container as Text, index };
    }
    node = siblingInLine(root, container, backwards);
  } else {
    node = container.childNodes[backwards ? offset - 1 : offset] ??
      (container === root || isBlockElement(container) ? null : siblingInLine(root, container, backwards));
  }
  while (node) {
    if (node.nodeType == Node.TEXT_NODE) {
      let length = (node as Text).data.length;
      if (length) {
        return { text: node as Text, index: backwards ? length - 1 : 0 };
      }
    } else if (node.nodeType == Node.ELEMENT_NODE) {
      if (isBlockElement(node) || (node as Element).tagName == "IMG") {
        return null;
      }
      let child = backwards ? node.lastChild : node.firstChild;
      if (child) {
        node = child;
        continue;
      }
    }
    node = siblingInLine(root, node, backwards);
  }
  return null;
}

/**
 * В исходном письме перед концом строки часто лежат пробелы, которых не видно.
 * После набранной буквы они стали бы видны, и текст начался бы с отступа.
 */
function dropInvisibleSpaces(root: HTMLElement, range: Range): void {
  let spaces: CharPosition[] = [];
  let position = charPosition(root, range.startContainer, range.startOffset, true);
  while (position && kCollapsibleSpace.test(position.text.data[position.index])) {
    spaces.push(position);
    position = charPosition(root, position.text, position.index, true);
  }
  if (!spaces.length) {
    return;
  }
  let atLineStart = !position && neighbourChar(root, spaces[spaces.length - 1].text, spaces[spaces.length - 1].index, true) === null;
  let next = charPosition(root, range.startContainer, range.startOffset, false);
  while (next && kCollapsibleSpace.test(next.text.data[next.index])) {
    next = charPosition(root, next.text, next.index + 1, false);
  }
  let atLineEnd = !next && neighbourChar(root, range.startContainer, range.startOffset, false) !== "x";
  if (!atLineStart && !atLineEnd) {
    return;
  }
  for (let { text, index } of spaces) {
    text.deleteData(index, 1);
  }
  let first = spaces[spaces.length - 1];
  range.setStart(first.text, first.index);
  range.collapse(true);
}

/** После удаления пробел мог оказаться в конце или начале строки и перестать отображаться. */
function keepSpaceVisible(root: HTMLElement, range: Range): void {
  let { startContainer: container, startOffset: offset } = range;
  if (keepsSpaces(container)) {
    return;
  }
  let before = charPosition(root, container, offset, true);
  let after = charPosition(root, container, offset, false);
  let target: CharPosition | null = null;
  if (before && before.text.data[before.index] == " "
      && isLineEdgeOrSpace(neighbourChar(root, container, offset, false))
      && !isLineEdgeOrSpace(neighbourChar(root, before.text, before.index, true))) {
    target = before;
  } else if (after && after.text.data[after.index] == " "
      && neighbourChar(root, container, offset, true) === null
      && !isLineEdgeOrSpace(neighbourChar(root, after.text, after.index + 1, false))) {
    target = after;
  }
  if (!target) {
    return;
  }
  target.text.replaceData(target.index, 1, kNbsp);
  range.setStart(container, offset);
  range.collapse(true);
}

function deepestNode(node: Node, backwards: boolean): Node {
  let current = node;
  while (current.lastChild || current.firstChild) {
    current = backwards ? current.lastChild! : current.firstChild!;
  }
  return current;
}

function previousNode(root: HTMLElement, node: Node): Node | null {
  let current: Node | null = node;
  while (current && current !== root) {
    if (current.previousSibling) {
      return deepestNode(current.previousSibling, true);
    }
    current = current.parentNode;
  }
  return null;
}

function nextNode(root: HTMLElement, node: Node): Node | null {
  let current: Node | null = node;
  while (current && current !== root) {
    if (current.nextSibling) {
      return deepestNode(current.nextSibling, false);
    }
    current = current.parentNode;
  }
  return null;
}

function rangeForAdjacentNode(node: Node | null, backwards: boolean): Range | null {
  if (!node) {
    return null;
  }
  let result = document.createRange();
  if (node.nodeType == Node.TEXT_NODE) {
    let text = node as Text;
    if (!text.data.length) {
      return null;
    }
    let offset = backwards ? text.data.length : 0;
    result.setStart(text, offset - (backwards ? 1 : 0));
    result.setEnd(text, offset + (backwards ? 0 : 1));
    return result;
  }
  result.selectNode(node);
  return result;
}

const kBlockTags = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DIV", "DL", "DT", "DD", "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6",
  "HEADER", "HR", "LI", "OL", "P", "SECTION", "TABLE", "TBODY", "THEAD", "TFOOT", "TR", "TD", "TH", "UL", "BR",
]);

function isBlockElement(node: Node | null): boolean {
  return !!node && node.nodeType == Node.ELEMENT_NODE && kBlockTags.has((node as Element).tagName);
}

/**
 * Пробелы и переводы строк между тегами исходного HTML (отступы подписи, таблиц) браузер не показывает.
 * Если удалять их по одному, Backspace/Delete «ничего не делают» десятки нажатий подряд.
 */
function isInvisibleWhitespace(node: Node | null): boolean {
  if (!node || node.nodeType != Node.TEXT_NODE) {
    return false;
  }
  let text = node as Text;
  if (/[^ \t\r\n\f]/.test(text.data)) {
    return false;
  }
  if (text.parentElement?.closest("pre")) {
    return false;
  }
  return !text.data.length
    || /[\r\n]/.test(text.data)
    || !text.previousSibling || !text.nextSibling
    || isBlockElement(text.previousSibling) || isBlockElement(text.nextSibling);
}

function adjacentCharacterRange(root: HTMLElement, range: Range, backwards: boolean): Range | null {
  if (!range.collapsed || range.startContainer.nodeType != Node.TEXT_NODE) {
    if (!range.collapsed) {
      return null;
    }
    let container = range.startContainer;
    if (container.nodeType != Node.ELEMENT_NODE) {
      return null;
    }
    let element = container as Element;
    let adjacent = backwards
      ? element.childNodes[range.startOffset - 1]
      : element.childNodes[range.startOffset];
    if (adjacent) {
      return rangeForAdjacentNode(deepestNode(adjacent, backwards), backwards);
    }
    // Курсор у границы элемента (начало абзаца, конец ячейки): соседний символ лежит за его пределами
    return rangeForAdjacentNode(
      element === root ? null : (backwards ? previousNode(root, element) : nextNode(root, element)),
      backwards,
    );
  }

  let text = range.startContainer as Text;
  let offset = range.startOffset;
  if (backwards) {
    if (offset > 0) {
      let result = document.createRange();
      result.setStart(text, offset - 1);
      result.setEnd(text, offset);
      return result;
    }
  } else if (offset < text.data.length) {
    let result = document.createRange();
    result.setStart(text, offset);
    result.setEnd(text, offset + 1);
    return result;
  }

  return rangeForAdjacentNode(
    backwards ? previousNode(root, text) : nextNode(root, text),
    backwards,
  );
}

function deleteSelection(root: HTMLElement, range: Range, backwards: boolean): boolean {
  let target = range.collapsed ? adjacentCharacterRange(root, range, backwards) : range;
  // Невидимые пробелы стираем и идём дальше, пока не дойдём до видимого символа
  for (let guard = 0; target && range.collapsed && guard < kMaxInvisibleSkips; guard++) {
    let node = target.startContainer;
    if (!(isInvisibleWhitespace(node) && node === target.endContainer)) {
      break;
    }
    // Живой Range сам сдвинется после удаления узла
    (node as Text).remove();
    target = adjacentCharacterRange(root, range, backwards);
  }
  if (!target) {
    return false;
  }
  target.deleteContents();
  target.collapse(true);
  keepSpaceVisible(root, target);
  setQuoteSelection(target);
  return true;
}

/**
 * Handle ordinary text editing without handing the quote's DOM tree back to
 * the browser's list/paragraph normalizer. This keeps the sender's original
 * elements, attributes and inline styles intact while still allowing inline
 * replies.
 */
export function applyQuoteTextInput(root: HTMLElement, event: InputEvent): boolean {
  let range = getQuoteSelection(root);
  if (!range) {
    return false;
  }

  switch (event.inputType) {
    case "insertText":
    case "insertReplacementText":
    case "insertFromYank": {
      let text = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
      if (!text) {
        return false;
      }
      insertText(root, range, text);
      return true;
    }
    case "insertFromPaste": {
      let text = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
      if (!text) {
        return false;
      }
      insertText(root, range, text);
      return true;
    }
    case "insertParagraph":
    case "insertLineBreak":
      replaceSelection(range, document.createElement("br"));
      return true;
    case "deleteContentBackward":
      return deleteSelection(root, range, true);
    case "deleteContentForward":
      return deleteSelection(root, range, false);
    case "deleteByCut":
    case "deleteContent":
      if (range.collapsed) {
        return false;
      }
      range.deleteContents();
      range.collapse(true);
      keepSpaceVisible(root, range);
      setQuoteSelection(range);
      return true;
    default:
      return false;
  }
}
