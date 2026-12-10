// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { inlineComposeStyles } from "../../../logic/Mail/ComposeSendStyles";

function parse(html: string): HTMLElement {
  return new DOMParser().parseFromString(`<body>${inlineComposeStyles(html)}</body>`, "text/html").body;
}

describe("Отправленное письмо выглядит как в редакторе", () => {
  test("абзацы без отступов и с интервалом 1", () => {
    let [first, second] = Array.from(parse("<p>&lt;a&gt;</p><p>&lt;/a&gt;</p>").querySelectorAll("p"));
    for (let p of [first, second]) {
      expect(p.style.margin).toMatch(/^0/);
      expect(p.style.lineHeight).toBe("1");
      expect(p.style.fontSize).toBe("16px");
    }
  });

  test("явное оформление важнее значений по умолчанию", () => {
    let p = parse(`<p style="line-height: 1.5; margin-bottom: 12px; font-size: 11pt">a</p>`).querySelector("p");
    expect(p.style.lineHeight).toBe("1.5");
    expect(p.style.marginBottom).toBe("12px");
    expect(p.style.fontSize).toBe("11pt");
  });

  test("отступы пробелами и двойные пробелы не схлопываются", () => {
    let ps = parse("<p>    &lt;id&gt;1&lt;/id&gt;</p><p>a   b c</p><p>x<br>  y</p>").querySelectorAll("p");
    expect(ps[0].textContent).toBe("    <id>1</id>");
    expect(ps[1].textContent).toBe("a   b c");
    expect(ps[2].textContent).toBe("x  y");
  });

  test("пустая строка сохраняет высоту", () => {
    let ps = parse("<p></p><p>a<br></p>").querySelectorAll("p");
    expect(ps[0].textContent).toBe(" ");
    expect(ps[1].textContent).toBe("a ");
  });

  test("подпись без отступов между строками и с зазором сверху", () => {
    let body = parse(`<p>a</p><footer class="signature"><p>Иван</p><p>Отдел</p></footer>`);
    expect(body.querySelector("footer").style.marginTop).toBe("1em");
    expect(body.querySelector("footer p").getAttribute("style")).toBe("margin: 0; line-height: 1");
  });

  test.each([
    `<p class="quote-header">X написал:</p><blockquote cite="mid:1"><p>  a</p></blockquote>`,
    `<hr><p class="forward-header">Пересылка</p><p>  a</p>`,
    `<div><blockquote type="cite"><p>  a</p></blockquote></div>`,
  ])("цитату не меняет: %s", quote => {
    let result = inlineComposeStyles("<p>ответ</p>" + quote);
    expect(result.endsWith(quote)).toBe(true);
    expect(result).toContain("line-height: 1");
  });

  test("документ внутри цитаты не отменяет оформление своего текста", () => {
    let html = `<p>ответ</p><p class="quote-header">X:</p><blockquote cite="mid:1"><html><body><p>a</p></body></html></blockquote>`;
    expect(parse(html).querySelector("p").style.lineHeight).toBe("1");
  });

  test("целый HTML-документ (перенаправление) не меняет", () => {
    let html = "<html><body><p>a</p></body></html>";
    expect(inlineComposeStyles(html)).toBe(html);
  });
});
