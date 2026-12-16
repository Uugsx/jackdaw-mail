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
    let length = graphemeLength(text.data, offset, backwards);
    result.setStart(text, offset - (backwards ? length : 0));
    result.setEnd(text, offset + (backwards ? 0 : length));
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
      result.setStart(text, offset - graphemeLength(text.data, offset, true));
      result.setEnd(text, offset);
      return result;
    }
  } else if (offset < text.data.length) {
    let result = document.createRange();
    result.setStart(text, offset);
    result.setEnd(text, offset + graphemeLength(text.data, offset, false));
    return result;
  }

  return rangeForAdjacentNode(
    backwards ? previousNode(root, text) : nextNode(root, text),
    backwards,
  );
}

function deleteSelection(root: HTMLElement, range: Range, backwards: boolean): boolean {
  if (deleteAcrossLines(root, range, backwards)) {
    return true;
  }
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
  let removedBreak = range.collapsed && !!target.cloneContents().querySelector("br");
  deleteRangeContents(root, target);
  if (removedBreak && backwards) {
    dropPlaceholderBreak(root, target);
  }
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
/** Блоки, которые считаются одной строкой текста и склеиваются по Backspace/Delete. */
const kLineTags = "address,blockquote,div,dd,dt,h1,h2,h3,h4,h5,h6,li,p,td,th";

function lineBlockOf(root: HTMLElement, node: Node): Element {
  let element = node.nodeType == Node.ELEMENT_NODE ? node as Element : node.parentElement!;
  let block = element.closest(kLineTags);
  return block && root.contains(block) ? block : root;
}

function cellOf(root: HTMLElement, node: Node): Element | null {
  let cell = lineBlockOf(root, node).closest("td,th");
  return cell && root.contains(cell) ? cell : null;
}

/** Есть ли в куске разметки что-то, что занимает место в строке. */
function hasVisibleContent(fragment: DocumentFragment, countBreaks: boolean): boolean {
  return /[^ \t\r\n\f]/.test(fragment.textContent ?? "") ||
    !!fragment.querySelector(countBreaks ? "img,br,hr,table" : "img,hr,table");
}

/** Ближайший видимый лист (текст, картинка, `<br>`) за пределами блока. */
function visibleLeafOutside(root: HTMLElement, block: Element, backwards: boolean): Node | null {
  let node = backwards ? previousNode(root, block) : nextNode(root, block);
  while (node) {
    if (node.nodeType == Node.TEXT_NODE) {
      if ((node as Text).data.length && !isInvisibleWhitespace(node)) {
        return node;
      }
    } else if (node.nodeType == Node.ELEMENT_NODE && /^(BR|IMG|HR)$/.test((node as Element).tagName)) {
      return node;
    }
    node = backwards ? previousNode(root, node) : nextNode(root, node);
  }
  return null;
}

function removeEmptyBlocks(root: HTMLElement, block: Element | null): void {
  while (block && block !== root && !block.matches("td,th") &&
      !block.textContent?.replace(/[ \t\r\n\f]/g, "") && !block.querySelector("img,br,hr,table")) {
    let parent: Element | null = block.parentElement;
    block.remove();
    block = parent;
  }
}

/** Переносит строчное содержимое начала блока `from` в точку `range` и убирает опустевший блок. */
function pullLine(root: HTMLElement, range: Range, from: Element): void {
  let target = lineBlockOf(root, range.startContainer);
  let tail = target.lastChild;
  if (tail?.nodeName == "BR" && !from.contains(tail)) {
    let rest = document.createRange();
    rest.setStart(range.startContainer, range.startOffset);
    rest.setEndBefore(tail);
    if (!hasVisibleContent(rest.cloneContents(), true)) {
      tail.remove();
    }
  }
  let content = document.createDocumentFragment();
  while (from.firstChild && !(from.firstChild.nodeType == Node.ELEMENT_NODE &&
      (from.firstChild as Element).matches(kLineTags + ",ul,ol,table"))) {
    let child = from.firstChild;
    let isBreak = child.nodeName == "BR";
    if (isBreak) {
      child.remove();
      break;
    }
    content.append(child);
  }
  let caret = range.cloneRange();
  let first = content.firstChild;
  range.insertNode(content);
  if (first) {
    caret.setStartBefore(first);
  }
  caret.collapse(true);
  range.setStart(caret.startContainer, caret.startOffset);
  range.collapse(true);
  removeEmptyBlocks(root, from);
}

/** Позиция сразу после (backwards) или перед листом. */
function caretAtLeaf(leaf: Node, atEnd: boolean): Range {
  let range = document.createRange();
  if (leaf.nodeType == Node.TEXT_NODE) {
    range.setStart(leaf, atEnd ? (leaf as Text).data.length : 0);
  } else if (atEnd && leaf.nodeName != "BR") {
    range.setStartAfter(leaf);
  } else {
    range.setStartBefore(leaf);
  }
  range.collapse(true);
  return range;
}

/**
 * Backspace в начале строки и Delete в её конце: строки склеиваются, как в браузере,
 * а не теряют букву соседней строки. Между ячейками таблицы ничего не происходит.
 */
function deleteAcrossLines(root: HTMLElement, range: Range, backwards: boolean): boolean {
  if (!range.collapsed) {
    return false;
  }
  let block = lineBlockOf(root, range.startContainer);
  if (block === root) {
    return false;
  }
  let side = document.createRange();
  side.selectNodeContents(block);
  if (backwards) {
    side.setEnd(range.startContainer, range.startOffset);
  } else {
    side.setStart(range.startContainer, range.startOffset);
  }
  let rest = side.cloneContents();
  let trailingBreak = !backwards && rest.querySelectorAll("br").length == 1;
  if (hasVisibleContent(rest, !trailingBreak)) {
    return false;
  }
  let leaf = visibleLeafOutside(root, block, backwards);
  if (!leaf || cellOf(root, leaf) !== cellOf(root, block)) {
    return !!cellOf(root, block);
  }
  let whole = document.createRange();
  whole.selectNodeContents(block);
  if (!hasVisibleContent(whole.cloneContents(), false) && !block.matches("td,th")) {
    let parent = block.parentElement;
    block.remove();
    removeEmptyBlocks(root, parent);
    setQuoteSelection(caretAtLeaf(leaf, backwards));
    return true;
  }
  if (backwards) {
    if (leaf.nodeName == "BR") {
      let owner = lineBlockOf(root, leaf);
      if (owner === root) {
        return false;
      }
      let caret = caretAtLeaf(leaf, false);
      (leaf as Element).remove();
      pullLine(root, caret, block);
      setQuoteSelection(caret);
      return true;
    }
    let caret = caretAtLeaf(leaf, true);
    pullLine(root, caret, block);
    setQuoteSelection(caret);
    return true;
  }
  let caret = range.cloneRange();
  pullLine(root, caret, lineBlockOf(root, leaf));
  setQuoteSelection(caret);
  return true;
}

/** Удаляет выделение; половинки двух разных строк склеиваются в одну. */
function deleteRangeContents(root: HTMLElement, range: Range): void {
  let startBlock = lineBlockOf(root, range.startContainer);
  let endBlock = lineBlockOf(root, range.endContainer);
  let sameCell = cellOf(root, range.startContainer) === cellOf(root, range.endContainer);
  range.deleteContents();
  range.collapse(true);
  if (sameCell && startBlock !== endBlock && startBlock !== root && endBlock !== root &&
      startBlock.isConnected && endBlock.isConnected &&
      !startBlock.contains(endBlock) && !endBlock.contains(startBlock)) {
    let caret = document.createRange();
    caret.selectNodeContents(startBlock);
    caret.collapse(false);
    pullLine(root, caret, endBlock);
    range.setStart(caret.startContainer, caret.startOffset);
    range.collapse(true);
  }
}

/** Перенос строки. В конце блока одиночный `<br>` не виден, поэтому за ним ставится второй. */
function insertBreak(root: HTMLElement, range: Range): void {
  if (!range.collapsed) {
    deleteRangeContents(root, range);
  }
  let br = document.createElement("br");
  range.insertNode(br);
  let block = lineBlockOf(root, br);
  let after = document.createRange();
  after.selectNodeContents(block);
  after.setStartAfter(br);
  if (!hasVisibleContent(after.cloneContents(), true)) {
    br.after(document.createElement("br"));
  }
  let caret = document.createRange();
  caret.setStartAfter(br);
  caret.collapse(true);
  setQuoteSelection(caret);
}

/** После удаления переноса второй `<br>`, поставленный ради пустой строки, больше не нужен. */
function dropPlaceholderBreak(root: HTMLElement, range: Range): void {
  let block = lineBlockOf(root, range.startContainer);
  let tail = block.lastChild;
  while (tail?.nodeType == Node.TEXT_NODE && !(tail as Text).data) {
    tail = tail.previousSibling;
  }
  if (tail?.nodeName != "BR") {
    return;
  }
  let before = document.createRange();
  before.selectNodeContents(block);
  before.setEnd(range.startContainer, range.startOffset);
  let content = before.cloneContents();
  if (!hasVisibleContent(content, true) || content.lastChild?.nodeName == "BR") {
    return;
  }
  let rest = document.createRange();
  rest.setStart(range.startContainer, range.startOffset);
  rest.setEndBefore(tail);
  if (!hasVisibleContent(rest.cloneContents(), true)) {
    tail.remove();
  }
}

/** Напечатали в пустой строке перед концом блока: `<br>`, державший её, больше не нужен. */
function dropTypedOverBreak(root: HTMLElement): void {
  let range = getQuoteSelection(root);
  if (range) {
    dropPlaceholderBreak(root, range);
  }
}

const graphemes = new Intl.Segmenter();

/** Длина целого знака (эмодзи, флаг, буква с ударением) у позиции в тексте. */
function graphemeLength(data: string, offset: number, backwards: boolean): number {
  let part = backwards ? data.slice(0, offset) : data.slice(offset);
  let segments = Array.from(graphemes.segment(part));
  let segment = backwards ? segments[segments.length - 1] : segments[0];
  return segment?.segment.length ?? 1;
}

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
      if (!range.collapsed) {
        deleteRangeContents(root, range);
      }
      insertText(root, range, text);
      dropTypedOverBreak(root);
      return true;
    }
    case "insertFromPaste": {
      let text = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
      if (!text) {
        return false;
      }
      if (!range.collapsed) {
        deleteRangeContents(root, range);
      }
      insertText(root, range, text);
      dropTypedOverBreak(root);
      return true;
    }
    case "insertParagraph":
    case "insertLineBreak":
      insertBreak(root, range);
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
      deleteRangeContents(root, range);
      keepSpaceVisible(root, range);
      setQuoteSelection(range);
      return true;
    default:
      return false;
  }
}
