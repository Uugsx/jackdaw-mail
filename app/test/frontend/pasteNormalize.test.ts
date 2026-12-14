// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Code from "@tiptap/extension-code";
import CodeBlock from "@tiptap/extension-code-block";
import { composeEditorExtensions } from "../../frontend/Shared/Editor/composeEditorExtensions";
import { normalizePastedMailHTML } from "../../frontend/Shared/Editor/pasteNormalize";

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${normalizePastedMailHTML(html)}</body>`, "text/html").body;
}

describe("вставка из чужой программы", () => {
  test("шрифт, размер и цвета снимаются, код разворачивается", () => {
    let body = parse(`<p style="font-family: Times; line-height: 2"><font face="Courier" color="#008000">a</font>
      <code>b</code> <span style="font-family: Consolas; font-size: 9pt; background: #fff; color: #000">c</span></p>`);
    expect(body.querySelector("font, code")).toBeNull();
    expect(body.innerHTML).not.toMatch(/Times|Courier|Consolas|9pt|#000|#fff/);
    expect(body.textContent).toContain("c");
  });

  test("блок кода становится абзацем с теми же строками и отступами", () => {
    let body = parse("<pre><span>SELECT</span> a\n    id\n\tFROM t;</pre>");
    expect(body.querySelector("pre")).toBeNull();
    expect(body.querySelectorAll("p br")).toHaveLength(2);
    expect(body.textContent).toContain("SELECT a");
    expect(body.textContent.replaceAll(" ", " ")).toBe("SELECT a    id    FROM t;");
  });

  test("жирный, ссылки, списки, таблицы и картинки остаются", () => {
    let body = parse(`<p><b>ж</b><span style="font-weight: 700">ж2</span><a href="https://example.com">л</a></p>
      <ul><li>п</li></ul><table><tr><td style="background-color: red; font-family: Arial">я</td></tr></table>
      <img src="data:image/png;base64,AA==" style="width: 10px">`);
    expect(body.querySelector("b")).not.toBeNull();
    expect(body.querySelector("span").style.fontWeight).toBe("700");
    expect(body.querySelector("a").getAttribute("href")).toBe("https://example.com");
    expect(body.querySelector("ul li")).not.toBeNull();
    expect(body.querySelector("td").style.backgroundColor).toBe("red");
    expect(body.querySelector("td").style.fontFamily).toBe("");
    expect(body.querySelector("img").style.width).toBe("10px");
  });

  test("копирование внутри редактора не меняется", () => {
    let html = `<p data-pm-slice="1 1 []"><span style="font-family: Georgia">a</span></p>`;
    expect(normalizePastedMailHTML(html)).toBe(html);
  });
});

describe("формат на всём выделении", () => {
  test("заливка, шрифт и размер ложатся и на код", () => {
    let editor = new Editor({
      extensions: [
        StarterKit.configure({ code: false, codeBlock: false }),
        Code.extend({ excludes: "" }),
        CodeBlock.extend({ marks: "_" }),
        ...composeEditorExtensions,
      ],
      content: "<p><code>значение</code> .</p><pre><code>SELECT 1</code></pre>",
    });
    editor.chain().selectAll().setHighlight({ color: "#FFFF00" }).setFontFamily("Georgia, serif").setFontSize("14pt").run();
    let body = new DOMParser().parseFromString(editor.getHTML(), "text/html").body;
    for (let code of Array.from(body.querySelectorAll("code"))) {
      let around = code.closest("p, pre").innerHTML;
      expect(around).toContain("<mark");
      expect(around).toContain("Georgia");
      expect(around).toContain("14pt");
    }
    editor.destroy();
  });
});
