// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Footer, emptyFooterRangeAtSelection, isFooterVisuallyEmpty } from "../../../frontend/Shared/Editor/Footer";
import ImageResize from "tiptap-extension-resize-image";
import { composeEditorExtensions } from "../../../frontend/Shared/Editor/composeEditorExtensions";
import { applyQuoteTextInput } from "../../../frontend/Mail/Composer/quoteEditorInput";

function createEditor(content: string): Editor {
  let element = document.createElement("div");
  document.body.appendChild(element);
  return new Editor({
    element,
    extensions: [
      StarterKit.configure({ bold: false, italic: false, strike: false }),
      Footer,
      ImageResize.configure({ allowBase64: true, inline: false }),
      ...composeEditorExtensions,
    ],
    content,
  });
}

function pressKey(editor: Editor, key: string): void {
  editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function footerPos(editor: Editor): number {
  let pos = -1;
  editor.state.doc.descendants((node, position) => {
    if (node.type.name == "footer") {
      pos = position;
    }
  });
  return pos;
}

const tableSignature = `<p></p><footer class="signature"><p></p>`
  + `<table><tbody><tr><td><p></p></td><td><p></p></td></tr></tbody></table><p></p></footer><p>Текст</p>`;

describe("подпись удаляется как обычный текст", () => {
  it("пустая подпись с таблицей распознаётся как пустая", () => {
    let editor = createEditor(tableSignature);
    let footer = editor.state.doc.nodeAt(footerPos(editor))!;
    expect(isFooterVisuallyEmpty(footer)).toBe(true);
  });

  it("подпись с текстом не считается пустой", () => {
    let editor = createEditor(`<p></p><footer class="signature"><p>С уважением</p></footer>`);
    expect(isFooterVisuallyEmpty(editor.state.doc.nodeAt(footerPos(editor))!)).toBe(false);
    editor.commands.setTextSelection(footerPos(editor) + 3);
    expect(emptyFooterRangeAtSelection(editor.state)).toBeNull();
  });

  it("Backspace в опустевшей подписи убирает её целиком", () => {
    let editor = createEditor(tableSignature);
    let cellPos = -1;
    editor.state.doc.descendants((node, position) => {
      if (cellPos < 0 && node.type.name == "tableCell") {
        cellPos = position + 2;
      }
    });
    editor.commands.setTextSelection(cellPos);
    pressKey(editor, "Backspace");
    expect(editor.getHTML()).not.toContain("<footer");
    expect(editor.getHTML()).toContain("Текст");
  });

  it("Delete в опустевшей подписи убирает её, соседний текст цел", () => {
    let editor = createEditor(`<p>до</p><footer class="signature"><p></p></footer><p>после</p>`);
    editor.commands.setTextSelection(footerPos(editor) + 2);
    pressKey(editor, "Delete");
    let html = editor.getHTML();
    expect(html).not.toContain("<footer");
    expect(html).toContain("до");
    expect(html).toContain("после");
  });

  it("подпись с картинкой не удаляется целиком по Backspace в пустом абзаце", () => {
    let editor = createEditor(`<p></p><footer class="signature"><p></p><img src="data:image/png;base64,AA=="></footer>`);
    editor.commands.setTextSelection(footerPos(editor) + 2);
    pressKey(editor, "Backspace");
    expect(editor.getHTML()).toContain("<img");
  });
});

describe("подпись внутри редактора цитаты", () => {
  function setup(html: string): HTMLElement {
    let root = document.createElement("div");
    root.contentEditable = "true";
    root.innerHTML = html;
    document.body.appendChild(root);
    return root;
  }

  function backspace(root: HTMLElement): boolean {
    return applyQuoteTextInput(root, new InputEvent("beforeinput", { inputType: "deleteContentBackward" }));
  }

  it("отступы между тегами не съедают нажатия Backspace", () => {
    let indent = "\n" + " ".repeat(20);
    let root = setup(`<footer class="signature"><table>${indent}<tbody>${indent}<tr>${indent}<td>`
      + `<p>Текст</p>${indent}</td>${indent}</tr>${indent}</tbody></table></footer><p>Низ</p>`);
    let caret = document.createRange();
    caret.setStart(root.lastElementChild!, 0);
    caret.collapse(true);
    let selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(caret);
    // Одно нажатие стирает «т», а не двадцать невидимых пробелов
    expect(backspace(root)).toBe(true);
    expect(root.querySelector("td p")!.textContent).toBe("Текс");
  });

  it("видимый пробел между строчными тегами удаляется как обычный символ", () => {
    let root = setup(`<p><b>а</b> <i>б</i></p>`);
    let italic = root.querySelector("i")!;
    let range = document.createRange();
    range.setStart(italic, 0);
    range.collapse(true);
    let selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    backspace(root);
    expect(root.textContent).toBe("аб");
  });
});
