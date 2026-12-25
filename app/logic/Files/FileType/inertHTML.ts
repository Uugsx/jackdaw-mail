import DOMPurify from "dompurify";

/** Отдельный экземпляр: у общего есть обработчики, рассчитанные на просмотр писем */
let purifier: ReturnType<typeof DOMPurify>;

/**
 * HTML из вложения, который можно только читать: без скриптов, форм, ссылок и загрузки из интернета.
 * Вложенные «страницы входа» остаются картинкой: ввести или отправить в них ничего нельзя.
 * @param images Картинки по Content-ID (`cid:`) → адрес data:
 */
export function inertHTML(html: string, images?: Map<string, string>): string {
  purifier ??= DOMPurify(window);
  let clean = purifier.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["svg", "math", "form", "input", "button", "select", "option", "textarea", "audio", "video", "source",
      "track", "picture", "map", "area", "dialog"],
    FORBID_ATTR: ["srcset", "background", "ping", "target", "action", "formaction", "autofocus", "popover"],
    WHOLE_DOCUMENT: true,
  });
  let doc = new DOMParser().parseFromString(clean, "text/html");
  for (let link of Array.from(doc.querySelectorAll("a"))) {
    let href = link.getAttribute("href");
    link.removeAttribute("href");
    if (href && !href.startsWith("#")) {
      link.setAttribute("title", href); // куда вела ссылка, видно, но перейти нельзя
    }
  }
  for (let img of Array.from(doc.querySelectorAll("img"))) {
    let src = img.getAttribute("src") ?? "";
    let embedded = /^cid:/i.test(src) ? images?.get(src.slice(4)) : /^data:image\//i.test(src) ? src : null;
    if (embedded) {
      img.setAttribute("src", embedded);
    } else {
      img.replaceWith(doc.createTextNode(img.getAttribute("alt") ?? ""));
    }
  }
  let styles = Array.from(doc.querySelectorAll("head style")).map(style => style.outerHTML).join("");
  return styles + (doc.body?.innerHTML ?? "");
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const kChunk = 0x8000;
  for (let i = 0; i < bytes.length; i += kChunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + kChunk));
  }
  return btoa(binary);
}
