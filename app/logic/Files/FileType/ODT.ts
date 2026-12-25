import { readZipEntry } from "./ZIP";
import { parseXML, escapeHTML, getAttrLocal, escapeAttr, descendants } from "./htmlHelper";
import { kMaxColumns, kMaxRows, kMaxSheets, rowsToHTML } from "./MSExcel";

/** Convert OpenDocument Text .odt to basic HTML.
 * Extracts text and minimal block/inline formatting (h1..h6, p, ul/li, table, b/i/u, a, br).
 * Ignores page layout, fonts, colors, images.
 * Minimal, no dependencies, browser-only. */
export async function odtToHTML(blob: Blob): Promise<string> {
  let buffer = await blob.arrayBuffer();
  let xml = await readZipEntry(buffer, "content.xml");
  return odtBodyToHTML(parseXML(xml));
}

/** OpenDocument Spreadsheet .ods: таблица на каждый лист, значения ячеек текстом */
export async function odsToHTML(blob: Blob): Promise<string> {
  let doc = parseXML(await readZipEntry(await blob.arrayBuffer(), "content.xml"));
  let body = descendants(doc, "spreadsheet")[0];
  if (!body) {
    throw new Error("Not an OpenDocument spreadsheet");
  }
  let html = "";
  for (let sheet of Array.from(body.children).filter(el => el.localName == "table").slice(0, kMaxSheets)) {
    html += `<h2>${escapeHTML(getAttrLocal(sheet, "name") ?? "")}</h2>` + rowsToHTML(odsRows(sheet));
  }
  return html;
}

/** Повторы (`number-rows-repeated` бывает миллион) ограничены размером предпросмотра */
function odsRows(sheet: Element): string[][] {
  let rows: string[][] = [];
  for (let row of descendants(sheet, "table-row")) {
    let cells: string[] = [];
    for (let cell of Array.from(row.children)) {
      if (cell.localName != "table-cell" && cell.localName != "covered-table-cell") {
        continue;
      }
      let text = Array.from(cell.children).filter(el => el.localName == "p").map(el => el.textContent).join("\n");
      let repeat = parseInt(getAttrLocal(cell, "number-columns-repeated") ?? "1") || 1;
      for (let i = 0; i < repeat && cells.length < kMaxColumns; i++) {
        cells.push(text);
      }
    }
    while (cells.length && !cells[cells.length - 1]) {
      cells.pop();
    }
    let repeat = parseInt(getAttrLocal(row, "number-rows-repeated") ?? "1") || 1;
    for (let i = 0; i < repeat && rows.length < kMaxRows; i++) {
      rows.push(cells);
    }
    if (rows.length >= kMaxRows) {
      break;
    }
  }
  return rows;
}

/** OpenDocument Presentation .odp: текст и таблицы каждого слайда, без картинок и оформления */
export async function odpToHTML(blob: Blob): Promise<string> {
  let doc = parseXML(await readZipEntry(await blob.arrayBuffer(), "content.xml"));
  let html = "";
  for (let [i, page] of descendants(doc, "page").entries()) {
    let content = "";
    for (let block of Array.from(page.getElementsByTagName("*")).filter(el => el.localName == "text-box" || el.localName == "table")) {
      content += block.localName == "table" ? odtTableToHTML(block) : odtChildrenToHTML(block);
    }
    html += `<section class="slide"><div class="slide-number">${i + 1}</div>${content}</section>`;
  }
  return html;
}

function odtBodyToHTML(doc: Document): string {
  let textEl = doc.getElementsByTagNameNS("*", "text")[0];
  return textEl ? odtChildrenToHTML(textEl) : "";
}

function odtChildrenToHTML(parent: Element): string {
  let html = "";
  for (let el of Array.from(parent.children)) {
    switch (el.localName) {
      case "h": {
        let n = Math.min(6, Math.max(1, parseInt(getAttrLocal(el, "outline-level") ?? "2")));
        html += `<h${n}>${odtInlineToHTML(el)}</h${n}>`;
        break;
      }
      case "p": {
        html += `<p>${odtInlineToHTML(el) || " "}</p>`;
        break;
      }
      case "list": {
        html += odtListToHTML(el);
        break;
      }
      case "table": {
        html += odtTableToHTML(el);
        break;
      }
    }
  }
  return html;
}

function odtListToHTML(list: Element): string {
  let html = "<ul>";
  for (let item of Array.from(list.children)) {
    if (item.localName != "list-item") {
      continue;
    }
    // Strip <p> wraps so text sits directly inside <li>; preserve nested lists.
    let body = odtChildrenToHTML(item).replace(/<p>/g, "").replace(/<\/p>/g, "<br>");
    body = body.replace(/<br>$/, "");
    html += `<li>${body || " "}</li>`;
  }
  return html + "</ul>";
}

function odtTableToHTML(table: Element): string {
  let html = "<table>";
  for (let row of Array.from(table.getElementsByTagNameNS("*", "table-row"))) {
    html += "<tr>";
    for (let cell of Array.from(row.getElementsByTagNameNS("*", "table-cell"))) {
      html += `<td>${odtChildrenToHTML(cell)}</td>`;
    }
    html += "</tr>";
  }
  return html + "</table>";
}

function odtInlineToHTML(parent: Element): string {
  let out = "";
  for (let node of Array.from(parent.childNodes)) {
    if (node.nodeType == 3) {
      out += escapeHTML(node.textContent ?? "");
      continue;
    }
    if (node.nodeType != 1) {
      continue;
    }
    let el = node as Element;
    switch (el.localName) {
      case "span": {
        out += odtInlineToHTML(el);
        break;
      }
      case "a": {
        let href = getAttrLocal(el, "href") ?? "";
        out += `<a href="${escapeAttr(href)}">${odtInlineToHTML(el)}</a>`;
        break;
      }
      case "line-break": {
        out += "<br>";
        break;
      }
      case "tab": {
        out += "\t";
        break;
      }
      case "s": {
        let c = parseInt(getAttrLocal(el, "c") ?? "1");
        out += " ".repeat(c);
        break;
      }
    }
  }
  return out;
}
