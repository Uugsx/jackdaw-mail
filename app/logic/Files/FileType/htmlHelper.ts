
export function parseXML(text: string): Document {
  let doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) {
    throw new Error("Malformed XML");
  }
  return doc;
}

/** Второе условие: для разборщиков, которые не выделяют локальное имя у атрибута с префиксом */
export function getAttrLocal(el: Element, localName: string): string | null {
  for (let i = 0; i < el.attributes.length; i++) {
    if (el.attributes[i].localName == localName || el.attributes[i].name.endsWith(":" + localName)) return el.attributes[i].value;
  }
  return null;
}

export function escapeHTML(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeAttr(s: string): string {
  return escapeHTML(s).replace(/"/g, "&quot;");
}

/** Потомки с этим локальным именем, в любом пространстве имён */
export function descendants(root: Document | Element, localName: string): Element[] {
  return Array.from(root.getElementsByTagName("*")).filter(element => element.localName == localName);
}
