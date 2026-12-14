/**
 * Редактор письма оформляет текст своим CSS (абзацы без отступов, интервал 1,
 * пробелы не схлопываются). В отправленном HTML этого CSS нет, поэтому перед
 * отправкой переносим его в атрибуты `style` — получатель видит то же,
 * что автор в редакторе.
 *
 * Меняется только свой текст: всё, начиная с цитаты исходного письма, не трогаем.
 */

/** Шрифт письма по умолчанию: им редактор показывает текст без своего оформления */
let editorFontFamily = "Aptos, Calibri, Arial, sans-serif";
let editorFontSize = "11pt";
const nbsp = " ";
const tabWidth = 4;

/** Начало чужого письма, см. `splitComposeQuote()` */
const quoteSelector = "p.quote-header, blockquote[cite], blockquote[type=cite], .gmail_quote, hr";
const headingSelector = "h1, h2, h3, h4, h5, h6";
const textBlockSelector = `p, ${headingSelector}`;

/** Окно письма сообщает шрифт из настроек, тот же, что в его CSS */
export function setComposeEditorFont(family: string, size: string) {
  editorFontFamily = family;
  editorFontSize = size;
}

export function inlineComposeStyles(html: string): string {
  // Целый HTML-документ — это перенаправленное чужое письмо, а не текст из редактора
  if (!html || typeof DOMParser == "undefined" || /^\s*<(!doctype|html|head|body)[\s>]/i.test(html)) {
    return html;
  }
  let body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  for (let element of Array.from(body.children)) {
    if (startsQuote(element)) {
      break;
    }
    styleTopLevel(element as HTMLElement);
    styleTree(element as HTMLElement);
  }
  return body.innerHTML;
}

function startsQuote(element: Element): boolean {
  let candidates = [element, ...Array.from(element.querySelectorAll(quoteSelector))];
  return candidates.some(el => el.matches(quoteSelector) && !el.closest("footer"));
}

/** Шрифт редактора, чтобы почтовая программа получателя не подставила свой.
 * Явно выбранный шрифт (на `span` внутри или в `style` блока) важнее. */
function styleTopLevel(element: HTMLElement) {
  if (element.matches("p, ul, ol, blockquote, table")) {
    addDefaultStyle(element, `font-family: ${editorFontFamily}; font-size: ${editorFontSize}`);
  } else if (element.matches(headingSelector)) {
    addDefaultStyle(element, `font-family: ${editorFontFamily}`);
  }
  if (element.matches("table")) {
    addDefaultStyle(element, "width: 100%");
  }
}

function styleTree(root: HTMLElement) {
  let elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
  for (let element of elements) {
    let inSignature = !!element.closest("footer.signature");
    if (element.matches("footer.signature")) {
      addDefaultStyle(element, "margin-top: 1em; line-height: 1");
    } else if (element.matches("p")) {
      addDefaultStyle(element, "margin: 0; line-height: 1");
    } else if (element.matches(`${headingSelector}, li, pre`)) {
      addDefaultStyle(element, "line-height: 1");
    } else if (element.matches("blockquote")) {
      addDefaultStyle(element, "margin-left: 0; padding-left: 20px; border-left: 3px solid #ccc; line-height: 1");
    } else if (element.matches("table") && !inSignature) {
      addDefaultStyle(element, "border-collapse: collapse; line-height: 1");
    } else if (element.matches("td, th") && !inSignature && !element.closest("blockquote")) {
      addDefaultStyle(element, "border: 1px solid #ccc; padding: 4px 8px; vertical-align: top");
    }
    if (element.matches("code") && element.closest("[style*=font-family]")) {
      addDefaultStyle(element, "font-family: inherit");
    }
    if (element.matches(textBlockSelector)) {
      keepSpaces(element);
      keepEmptyLine(element);
    }
  }
}

/** Ставит свойства в начало `style`: всё, что задано явно, их перебивает */
function addDefaultStyle(element: HTMLElement, css: string) {
  let own = element.getAttribute("style");
  element.setAttribute("style", own ? `${css}; ${own}` : css);
}

/** HTML схлопывает пробелы, редактор — нет. Неразрывный пробел вместо каждого
 * второго сохраняет отступы и в Outlook, и оставляет строке место для переноса. */
function keepSpaces(block: HTMLElement) {
  let collapses = true; // в начале строки обычный пробел не виден
  let visit = (node: Node) => {
    if (node.nodeType == Node.TEXT_NODE) {
      let text = node.textContent;
      // Переносы строк бывают только в исходнике HTML (подписи, шаблоны)
      if (/[\r\n]/.test(text)) {
        return;
      }
      let result = "";
      for (let char of text.replaceAll("\t", " ".repeat(tabWidth))) {
        if (char == " ") {
          result += collapses ? nbsp : " ";
          collapses = !collapses;
        } else {
          result += char;
          collapses = false;
        }
      }
      node.textContent = result;
    } else if (node.nodeName == "BR") {
      collapses = true;
    } else if (node.nodeName == "IMG") {
      collapses = false;
    } else {
      node.childNodes.forEach(visit);
    }
  };
  block.childNodes.forEach(visit);
}

/** Пустая строка в редакторе имеет высоту, пустой `<p>` в письме — нет */
function keepEmptyLine(block: HTMLElement) {
  let isEmpty = !block.textContent && !block.querySelector("img");
  if (isEmpty && !block.querySelector("br") || block.lastChild?.nodeName == "BR") {
    block.append(nbsp);
  }
}
