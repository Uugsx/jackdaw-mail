// @vitest-environment happy-dom
/** Картинка в цитате ответа получает рамку с уголками, разметка письма при этом не меняется. */
import { describe, expect, it } from "vitest";
import { QuoteImageResizer } from "../../../frontend/Mail/Composer/quoteImageResize";

describe("рамка картинки в цитате", () => {
  it("показывает четыре уголка вне письма и убирает их", () => {
    let root = document.createElement("div");
    let html = '<p><img src="cid:example"></p>';
    root.innerHTML = html;
    document.body.append(root);
    let resizer = new QuoteImageResizer(root, () => {}, () => {});
    resizer.select(root.querySelector("img")!);
    expect(document.querySelectorAll('[data-quote-image-resize="handle"]')).toHaveLength(4);
    expect(root.innerHTML).toBe(html);
    resizer.hide();
    expect(document.querySelectorAll("[data-quote-image-resize]")).toHaveLength(0);
    root.remove();
  });
});
