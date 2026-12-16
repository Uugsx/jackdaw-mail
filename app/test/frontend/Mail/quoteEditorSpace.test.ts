// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { applyQuoteTextInput } from "../../../frontend/Mail/Composer/quoteEditorInput";

const nbsp = " ";

function quote(html: string): HTMLElement {
  let root = document.createElement("div");
  root.contentEditable = "true";
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

function caret(node: Node, offset: number): void {
  document.getSelection()!.removeAllRanges();
  let range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  document.getSelection()!.addRange(range);
}

function type(root: HTMLElement, ...chars: string[]): void {
  for (let data of chars) {
    applyQuoteTextInput(root, new InputEvent("beforeinput", { inputType: "insertText", data }));
  }
}

function caretAtEnd(root: HTMLElement, selector: string): HTMLElement {
  let element = root.querySelector<HTMLElement>(selector)!;
  caret(element, element.childNodes.length);
  return element;
}

describe("пробел в цитате ответа виден сразу", () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ["в конце строки", "<p>Вопрос?</p>", "p"],
    ["после заливки", `<p><span style="background:yellow">Да</span></p>`, "span"],
    ["после жирного", "<p>а <b>слово</b></p>", "b"],
    ["после ссылки", `<p>а <a href="https://example.com">ссылка</a></p>`, "p"],
    ["в ячейке таблицы", "<table><tbody><tr><td>ячейка</td></tr></tbody></table>", "td"],
    ["перед <br>", "<p><span>строка</span><br>дальше</p>", "span"],
  ])("%s", (_name, html, selector) => {
    let root = quote(html);
    let element = caretAtEnd(root, selector);
    if (html.includes("<br>")) {
      caret(element, element.childNodes.length);
    }
    let before = element.textContent!;
    type(root, " ");
    expect(element.textContent).toBe(before + nbsp);
  });

  it("после слова неразрывный пробел становится обычным", () => {
    let root = quote("<p>Вопрос?</p>");
    let p = caretAtEnd(root, "p");
    type(root, " ", "Д", "а");
    expect(p.textContent).toBe("Вопрос? Да");
  });

  it("два пробела подряд", () => {
    let root = quote("<p>раз</p>");
    let p = caretAtEnd(root, "p");
    type(root, " ", " ");
    expect(p.textContent).toBe(`раз${nbsp}${nbsp}`);
    type(root, "д");
    expect(p.textContent).toBe(`раз${nbsp} д`);
  });

  it("перед существующим текстом", () => {
    let root = quote("<p>раздва</p>");
    let p = root.querySelector("p")!;
    caret(p.firstChild!, 3);
    type(root, " ");
    expect(p.textContent).toBe("раз два");
  });

  it("второй пробел между словами", () => {
    let root = quote("<p>раз два</p>");
    let p = root.querySelector("p")!;
    caret(p.firstChild!, 3);
    type(root, " ");
    expect(p.textContent).toBe(`раз${nbsp} два`);
  });

  it("в начале абзаца", () => {
    let root = quote("<p>текст</p>");
    let p = root.querySelector("p")!;
    caret(p.firstChild!, 0);
    type(root, " ");
    expect(p.textContent).toBe(`${nbsp}текст`);
  });

  it("в <pre> пробелы остаются обычными", () => {
    let root = quote("<pre>код</pre>");
    let pre = caretAtEnd(root, "pre");
    type(root, " ", " ");
    expect(pre.textContent).toBe("код  ");
  });

  it("Backspace после пробела оставляет пробел видимым", () => {
    let root = quote("<p>раз д</p>");
    let p = root.querySelector("p")!;
    caret(p.firstChild!, 5);
    applyQuoteTextInput(root, new InputEvent("beforeinput", { inputType: "deleteContentBackward" }));
    expect(p.textContent).toBe(`раз${nbsp}`);
  });

  it("Backspace стирает ровно набранный неразрывный пробел", () => {
    let root = quote("<p><b>слово</b></p>");
    let p = caretAtEnd(root, "p");
    type(root, " ");
    applyQuoteTextInput(root, new InputEvent("beforeinput", { inputType: "deleteContentBackward" }));
    expect(p.textContent).toBe("слово");
  });

  function backspace(root: HTMLElement): void {
    applyQuoteTextInput(root, new InputEvent("beforeinput", { inputType: "deleteContentBackward" }));
  }

  it("пробел остаётся видимым после удаления набранного за ним слова", () => {
    let root = quote("<p>Вопрос?</p>");
    let p = caretAtEnd(root, "p");
    type(root, " ", "а");
    backspace(root);
    expect(p.textContent).toBe(`Вопрос?${nbsp}`);
    type(root, "я");
    expect(p.textContent).toBe("Вопрос? я");
  });

  it("второе слово стёрто: пробел после первого виден", () => {
    let root = quote("<p>Вопрос?</p>");
    let p = caretAtEnd(root, "p");
    type(root, " ", "а", " ", "б");
    backspace(root);
    expect(p.textContent).toBe(`Вопрос? а${nbsp}`);
  });

  it.each([
    ["пробел", "<p>Вопрос? </p>"],
    ["перевод строки и отступ", "<p>Вопрос?\n   </p>"],
    ["пробел в отдельном span", "<p>Вопрос?<span> </span></p>"],
  ])("невидимый хвост исходного письма не становится отступом: %s", (_name, html) => {
    let root = quote(html);
    let p = root.querySelector("p")!;
    let last: Node = p;
    while (last.lastChild) {
      last = last.lastChild;
    }
    caret(last, (last as Text).data.length);
    type(root, "а");
    expect(p.textContent).toBe("Вопрос?а");
  });

  it("видимый пробел между словами при наборе не пропадает", () => {
    let root = quote("<p>раз <b>два</b></p>");
    let p = root.querySelector("p")!;
    caret(p.firstChild!, 4);
    type(root, "и");
    expect(p.textContent).toBe("раз идва");
  });
});
