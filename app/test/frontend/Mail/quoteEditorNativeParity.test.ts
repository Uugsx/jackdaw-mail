// @vitest-environment happy-dom
/** Редактор цитаты ведёт себя как обычное поле ввода: строки, переносы, эмодзи, отмена. */
import { describe, expect, it, afterEach } from "vitest";
import { applyQuoteTextInput } from "../../../frontend/Mail/Composer/quoteEditorInput";
import { QuoteHistory } from "../../../frontend/Mail/Composer/quoteEditorHistory";

function quote(html: string, node: (root: HTMLElement) => [Node, number], end?: (root: HTMLElement) => [Node, number]) {
  let root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  let [container, offset] = node(root);
  document.getSelection()!.setBaseAndExtent(container, offset, ...(end ? end(root) : [container, offset] as [Node, number]));
  return root;
}
const text = (selector: string, offset: number) => (root: HTMLElement): [Node, number] =>
  [root.querySelector(selector)!.firstChild!, offset];
const input = (root: HTMLElement, inputType: string, data: string | null = null) =>
  applyQuoteTextInput(root, { inputType, data, dataTransfer: null } as InputEvent);
const two = '<div id="a">первая</div><div id="b">вторая</div>';

afterEach(() => document.body.replaceChildren());

describe("склейка строк", () => {
  it("Backspace в начале строки", () => {
    let root = quote(two, text("#b", 0));
    input(root, "deleteContentBackward");
    expect(root.querySelectorAll("div")).toHaveLength(1);
    expect(root.textContent).toBe("перваявторая");
  });
  it("Delete в конце строки", () => {
    let root = quote(two, text("#a", 6));
    input(root, "deleteContentForward");
    expect(root.querySelectorAll("div")).toHaveLength(1);
    expect(root.textContent).toBe("перваявторая");
  });
  it("Backspace на пустой строке убирает только её", () => {
    let root = quote('<div>первая</div><div id="e"><br></div><div>третья</div>', r => [r.querySelector("#e")!, 0]);
    input(root, "deleteContentBackward");
    expect(root.innerHTML).toBe("<div>первая</div><div>третья</div>");
  });
  it("выделение через две строки", () => {
    let root = quote(two, text("#a", 3), text("#b", 3));
    input(root, "deleteContentBackward");
    expect(root.querySelectorAll("div")).toHaveLength(1);
    expect(root.textContent).toBe("перрая");
  });
  it("печать поверх выделения через две строки", () => {
    let root = quote(two, text("#a", 3), text("#b", 3));
    input(root, "insertText", "x");
    expect(root.querySelectorAll("div")).toHaveLength(1);
    expect(root.textContent).toBe("перxрая");
  });
  it("между ячейками таблицы ничего не удаляется", () => {
    let html = '<table><tbody><tr><td id="a">одна</td><td id="b">две</td></tr></tbody></table>';
    let root = quote(html, text("#b", 0));
    expect(input(root, "deleteContentBackward")).toBe(true);
    expect(root.innerHTML).toBe(html);
    document.getSelection()!.collapse(root.querySelector("#a")!.firstChild, 4);
    expect(input(root, "deleteContentForward")).toBe(true);
    expect(root.innerHTML).toBe(html);
  });
});

describe("перенос строки", () => {
  it("в конце блока получает видимую пустую строку", () => {
    let root = quote(two, text("#a", 6));
    input(root, "insertParagraph");
    expect(root.querySelector("#a")!.innerHTML).toBe("первая<br><br>");
  });
  it("после набора текста лишнего br в конце не остаётся", () => {
    let root = quote(two, text("#a", 6));
    input(root, "insertParagraph");
    input(root, "insertText", "н");
    expect(root.querySelector("#a")!.innerHTML).toBe("первая<br>н");
  });
  it("посередине добавляет один br", () => {
    let root = quote(two, text("#a", 3));
    input(root, "insertParagraph");
    expect(root.querySelector("#a")!.innerHTML).toBe("пер<br>вая");
  });
});

describe("эмодзи удаляются целиком", () => {
  for (let [name, sign] of [["палец", "👍"], ["флаг", "🇷🇺"], ["семья", "👩‍👧"]]) {
    it(`Backspace: ${name}`, () => {
      let root = quote(`<div id="a">да ${sign}</div>`, text("#a", 3 + sign.length));
      input(root, "deleteContentBackward");
      expect(root.textContent!.replace(/ /g, " ")).toBe("да ");
    });
    it(`Delete: ${name}`, () => {
      let root = quote(`<div id="a">да${sign}</div>`, text("#a", 2));
      input(root, "deleteContentForward");
      expect(root.textContent).toBe("да");
    });
  }
});

describe("отмена и повтор", () => {
  function edit(root: HTMLElement, history: QuoteHistory, type: string, data: string | null = null) {
    history.before(type);
    input(root, type, data);
    history.after();
  }
  it("набор подряд отменяется одним шагом и возвращается", () => {
    let root = quote('<div id="a">текст</div>', text("#a", 5));
    let history = new QuoteHistory(root);
    for (let letter of "абв") {
      edit(root, history, "insertText", letter);
    }
    expect(history.undo()).toBe(true);
    expect(root.textContent).toBe("текст");
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(root.textContent).toBe("текстабв");
  });
  it("удаление после набора это отдельный шаг", () => {
    let root = quote('<div id="a">текст</div>', text("#a", 5));
    let history = new QuoteHistory(root);
    edit(root, history, "insertText", "а");
    edit(root, history, "deleteContentBackward");
    history.undo();
    expect(root.textContent).toBe("текста");
    history.undo();
    expect(root.textContent).toBe("текст");
  });
  it("перестановка курсора начинает новый шаг", () => {
    let root = quote('<div id="a">текст</div>', text("#a", 5));
    let history = new QuoteHistory(root);
    edit(root, history, "insertText", "а");
    document.getSelection()!.collapse(root.querySelector("#a")!.firstChild, 0);
    edit(root, history, "insertText", "б");
    history.undo();
    expect(root.textContent).toBe("текста");
  });
});
