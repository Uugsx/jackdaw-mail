import { readZipEntry, readZipEntryBytes } from "./ZIP";
import { parseXML, escapeHTML, getAttrLocal, descendants } from "./htmlHelper";
import { bytesToBase64 } from "./inertHTML";

const kMaxSlides = 300;
const kMaxImageBytes = 5 * 1024 * 1024;
const kMaxAllImagesBytes = 40 * 1024 * 1024;
const kImageTypes: Record<string, string> = {
  "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "bmp": "image/bmp", "webp": "image/webp",
};

/** Convert Microsoft PowerPoint .pptx to basic HTML: one block per slide with its text, tables and pictures.
 * Ignores layout, colors, animations, charts, notes. */
export async function pptxToHTML(blob: Blob): Promise<string> {
  let buffer = await blob.arrayBuffer();
  let presentation = parseXML(await readZipEntry(buffer, "ppt/presentation.xml"));
  let targets = await readRelations(buffer, "ppt/presentation.xml");
  let html = "";
  let budget = { bytes: kMaxAllImagesBytes };
  let number = 0;
  for (let slide of descendants(presentation, "sldId").slice(0, kMaxSlides)) {
    number++;
    let path = targets.get(relationID(slide, "id"));
    let content = "";
    try {
      content = await slideToHTML(buffer, path, budget);
    } catch (ex) {
      console.error("slide", number, ex); // один повреждённый слайд не мешает остальным
    }
    html += `<section class="slide"><div class="slide-number">${number}</div>${content}</section>`;
  }
  return html;
}

async function slideToHTML(buffer: ArrayBuffer, path: string, budget: { bytes: number }): Promise<string> {
  let doc = parseXML(await readZipEntry(buffer, path));
  let targets = await readRelations(buffer, path);
  let html = "";
  // Fallback повторяет содержимое Choice для старых программ
  let parts = Array.from(doc.getElementsByTagName("*"))
    .filter(element => ["sp", "pic", "tbl"].includes(element.localName) && !hasAncestor(element, "Fallback"));
  for (let part of parts) {
    if (part.localName == "sp") {
      let body = descendants(part, "txBody")[0];
      let type = descendants(part, "ph")[0]?.getAttribute("type");
      let isTitle = type == "title" || type == "ctrTitle";
      let paragraphs = body ? descendants(body, "p").map(paragraphText).filter(text => text.trim()) : [];
      html += isTitle && paragraphs.length
        ? `<h2>${paragraphs.join("<br>")}</h2>`
        : paragraphs.map(text => `<p>${text}</p>`).join("");
    } else if (part.localName == "tbl") {
      html += "<table>" + descendants(part, "tr").map(row =>
        "<tr>" + descendants(row, "tc").map(cell =>
          `<td>${descendants(cell, "p").map(paragraphText).join("<br>")}</td>`).join("") + "</tr>").join("") + "</table>";
    } else {
      let blip = descendants(part, "blip")[0];
      html += blip ? await pictureToHTML(buffer, targets.get(relationID(blip, "embed")), budget) : "";
    }
  }
  return html;
}

function hasAncestor(element: Element, localName: string): boolean {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.localName == localName) {
      return true;
    }
  }
  return false;
}

function paragraphText(paragraph: Element): string {
  return Array.from(paragraph.getElementsByTagName("*"))
    .map(element => element.localName == "t" ? escapeHTML(element.textContent) : element.localName == "br" ? "<br>" : "")
    .join("");
}

async function pictureToHTML(buffer: ArrayBuffer, path: string | undefined, budget: { bytes: number }): Promise<string> {
  let type = kImageTypes[path?.split(".").pop().toLowerCase()];
  if (!type) {
    return "";
  }
  try {
    let bytes = await readZipEntryBytes(buffer, path);
    if (bytes.length > kMaxImageBytes || bytes.length > budget.bytes) {
      return "";
    }
    budget.bytes -= bytes.length;
    return `<img src="data:${type};base64,${bytesToBase64(bytes)}">`;
  } catch {
    return "";
  }
}

/** r:id, r:embed. У слайда есть и свой `id`, без префикса, поэтому сначала ищем с префиксом. */
function relationID(element: Element, name: string): string {
  return element.getAttribute("r:" + name)
    ?? element.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", name)
    ?? getAttrLocal(element, name);
}

/** Ссылки части документа: Id → путь внутри архива */
async function readRelations(buffer: ArrayBuffer, path: string): Promise<Map<string, string>> {
  let folder = path.slice(0, path.lastIndexOf("/"));
  let result = new Map<string, string>();
  let xml: string;
  try {
    xml = await readZipEntry(buffer, `${folder}/_rels/${path.slice(folder.length + 1)}.rels`);
  } catch {
    return result; // у слайда без картинок файла ссылок может не быть
  }
  for (let relation of descendants(parseXML(xml), "Relationship")) {
    if (relation.getAttribute("TargetMode") != "External") {
      result.set(relation.getAttribute("Id"), resolvePath(folder, relation.getAttribute("Target") ?? ""));
    }
  }
  return result;
}

function resolvePath(folder: string, target: string): string {
  if (target.startsWith("/")) {
    return target.slice(1);
  }
  let parts = folder.split("/");
  for (let part of target.split("/")) {
    if (part == "..") {
      parts.pop();
    } else if (part != ".") {
      parts.push(part);
    }
  }
  return parts.join("/");
}
