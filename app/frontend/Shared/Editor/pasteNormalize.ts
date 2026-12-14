import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";

/** Ширина табуляции во вставленном коде */
const kTab = "    ";
/** Оформление, которое приносит чужая программа и которое ломает вид письма */
const kTextStyles = ["font-family", "font-size", "line-height", "letter-spacing", "color",
  "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "text-indent", "white-space"];
const kBlockStyles = [...kTextStyles, "background", "background-color"];
const kKeepLayout = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "COL", "COLGROUP", "IMG"]);

/** Пробелы, которые HTML схлопнул бы, превращаем в неразрывные */
function keepSpaces(text: string, atLineStart: boolean): string {
  let result = text.replace(/\t/g, kTab)
    .replace(/ {2,}/g, run => "  ".repeat(Math.ceil(run.length / 2)).slice(0, run.length));
  return atLineStart ? result.replace(/^ /, " ") : result;
}

/** Перед этим текстом в блоке ничего нет: начальный пробел HTML не покажет */
function startsLine(node: Node, block: Node): boolean {
  for (let current = node; current && current != block; current = current.parentNode) {
    if (current.previousSibling) {
      return current.previousSibling.nodeName == "BR";
    }
  }
  return true;
}

/** `<pre>` и `white-space: pre`: переносы и отступы должны пережить снятие оформления */
function preserveWhitespace(element: Element, doc: Document): void {
  let walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let texts: Text[] = [];
  while (walker.nextNode()) {
    texts.push(walker.currentNode as Text);
  }
  for (let node of texts) {
    let lines = node.data.split(/\r?\n/);
    let parts: Node[] = [];
    let atStart = startsLine(node, element);
    lines.forEach((line, index) => {
      if (index) {
        parts.push(doc.createElement("br"));
      }
      if (line) {
        parts.push(doc.createTextNode(keepSpaces(line, index > 0 || atStart)));
      }
    });
    node.replaceWith(...parts);
  }
}

/**
 * Приводит вставку из чужой программы (IDE, PL/SQL, Excel, Word, браузер) к шрифту письма.
 * Жирный, курсив, подчёркивание, ссылки, списки, таблицы и картинки остаются.
 * Копирование внутри редактора (`data-pm-slice`) не трогаем: там оформление задал пользователь.
 */
export function normalizePastedMailHTML(html: string): string {
  if (typeof DOMParser == "undefined" || html.includes("data-pm-slice")) {
    return html;
  }
  let doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("style, script, meta, link, title").forEach(element => element.remove());

  for (let pre of Array.from(doc.body.querySelectorAll("pre"))) {
    preserveWhitespace(pre, doc);
    let paragraph = doc.createElement("p");
    paragraph.append(...Array.from(pre.childNodes));
    pre.replaceWith(paragraph);
  }
  for (let element of Array.from(doc.body.querySelectorAll<HTMLElement>("[style*='white-space']"))) {
    if (element.style.whiteSpace.startsWith("pre")) {
      preserveWhitespace(element, doc);
    }
  }
  for (let element of Array.from(doc.body.querySelectorAll<HTMLElement>("*"))) {
    let keepLayout = kKeepLayout.has(element.tagName);
    for (let property of keepLayout ? kTextStyles : kBlockStyles) {
      element.style?.removeProperty(property);
    }
    if (element.getAttribute("style") == "") {
      element.removeAttribute("style");
    }
    if (!keepLayout) {
      element.removeAttribute("bgcolor");
    }
    element.removeAttribute("class");
  }
  for (let element of Array.from(doc.body.querySelectorAll("code, tt, kbd, samp, font"))) {
    element.replaceWith(...Array.from(element.childNodes));
  }
  return doc.body.innerHTML;
}

export const ComposePasteNormalize = Extension.create({
  name: "composePasteNormalize",
  addProseMirrorPlugins() {
    return [new Plugin({ props: { transformPastedHTML: normalizePastedMailHTML } })];
  },
});
