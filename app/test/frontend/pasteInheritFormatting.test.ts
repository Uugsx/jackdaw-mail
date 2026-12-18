// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { composeEditorExtensions } from "../../frontend/Shared/Editor/composeEditorExtensions";
import { ComposePasteNormalize } from "../../frontend/Shared/Editor/pasteNormalize";

function makeEditor(content: string): Editor {
  let element = document.createElement("div");
  document.body.appendChild(element);
  return new Editor({
    element,
    extensions: [StarterKit.configure({ bold: false, italic: false, strike: false }),
      ...composeEditorExtensions, ComposePasteNormalize],
    content,
  });
}

const kTarget = `<p style="line-height: 1.5; margin-bottom: 8pt"></p>`;

describe("вставка в письмо берёт оформление абзаца под курсором", () => {
  test.each([
    ["простой текст", (editor: Editor) => editor.view.pasteText("один\nдва\nтри")],
    ["HTML", (editor: Editor) => editor.view.pasteHTML("<p>один</p><p style='line-height: 3'>два</p><p>три</p>")],
  ])("%s", (_name, paste) => {
    let editor = makeEditor(kTarget);
    paste(editor);
    let paragraphs = [...editor.view.dom.querySelectorAll("p")];
    expect(paragraphs.map(p => p.textContent)).toEqual(["один", "два", "три"]);
    for (let p of paragraphs) {
      expect(p.style.lineHeight).toBe("1.5");
      expect(p.style.marginBottom).toBe("8pt");
    }
    editor.destroy();
  });

  test("пустые строки простого текста не пропадают", () => {
    let editor = makeEditor("<p></p>");
    editor.view.pasteText("один\r\n\r\nдва\n");
    expect(editor.getHTML()).toBe("<p>один</p><p></p><p>два</p>");
    editor.destroy();
  });

  test("без оформления в месте вставки ничего не добавляет", () => {
    let editor = makeEditor("<p></p>");
    editor.view.pasteText("один\nдва");
    expect(editor.getHTML()).toBe("<p>один</p><p>два</p>");
    editor.destroy();
  });
});
