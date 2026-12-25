import { Attachment } from "../../../logic/Abstract/Attachment";
import { docxToHTML } from "../../../logic/Files/FileType/MSWord";
import { docToHTML } from "../../../logic/Files/FileType/MSWordBinary";
import { odpToHTML, odsToHTML, odtToHTML } from "../../../logic/Files/FileType/ODT";
import { rowsToHTML, xlsxToHTML } from "../../../logic/Files/FileType/MSExcel";
import { xlsToHTML } from "../../../logic/Files/FileType/MSExcelBinary";
import { pptxToHTML } from "../../../logic/Files/FileType/MSPowerPoint";
import { isRTF, rtfToHTML } from "../../../logic/Files/FileType/RTF";
import { openCompoundFile } from "../../../logic/Files/FileType/CompoundFile";
import { listZipEntries } from "../../../logic/Files/FileType/ZIP";
import { parseCSV } from "../../../logic/Files/FileType/CSV";
import { formatXML } from "../../../logic/Files/FileType/XMLText";
import { formatJSON } from "../../../logic/Files/FileType/JSONText";
import { decodeMarkup, decodeText } from "../../../logic/Files/FileType/TextEncoding";
import { inertHTML } from "../../../logic/Files/FileType/inertHTML";
import { tiffPageCount } from "../../../logic/Files/FileType/TIFF";
import { escapeAttr, escapeHTML } from "../../../logic/Files/FileType/htmlHelper";
import { appGlobal } from "../../../logic/app";
import { dataURLToBlob, UserError } from "../../../logic/util/util";
import { emlToHTML, icsToHTML, msgToHTML, truncatedNote, vcfToHTML, zipToHTML } from "./previewCards";
import { needsSystemImage, previewFormat, previewKind, textLanguage, type PreviewKind } from "./previewFormats";
import { gt } from "../../../l10n/l10n";
import AttachmentPreview from "./AttachmentPreview.svelte";
import { mount, unmount } from "svelte";
import { ArrayColl } from "svelte-collections";

export { decodeText, needsSystemImage, previewKind, type PreviewKind };

/**
 * Предпросмотр вложения в приложении, как в Outlook: без внешних программ.
 * Список форматов: в `previewFormats.ts`. Вложениям не доверяем: скрипты и макросы не выполняются,
 * из интернета ничего не загружается, ссылки и формы не работают.
 */

export function canPreviewAttachment(attachment: Attachment): boolean {
  return !!previewKind(attachment.filename, attachment.mimeType);
}

/** Word, Excel и текст разбираются целиком в памяти; больше этого — только во внешнем приложении */
export const kMaxHTMLPreviewBytes = 25 * 1024 * 1024;

/** Длиннее: без отступов: форматирование заняло бы заметное время */
const kMaxFormatChars = 5 * 1024 * 1024;
/** Длиннее: без подсветки */
const kMaxHighlightChars = 300 * 1024;

/** Запрет для самой страницы предпросмотра: без него она унаследовала бы от приложения картинки из интернета */
const kDocumentCSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">`;

const kDocumentStyle = `<style>
  body { font: 14px system-ui, -apple-system, "Segoe UI", sans-serif; margin: 24px; color: #111; background: #fff; }
  table { border-collapse: collapse; margin-bottom: 16px; }
  td, th { border: 1px solid #ccc; padding: 2px 6px; vertical-align: top; white-space: pre-wrap; }
  h2 { font-size: 15px; margin: 16px 0 8px; }
  pre { white-space: pre-wrap; word-break: break-word; font: 13px ui-monospace, Menlo, monospace; }
  img { max-width: 100%; }
  .note { margin: 0 0 16px; padding: 8px 12px; background: #fff6dd; color: #5c4400; border-radius: 4px; }
  .fields { margin-bottom: 16px; }
  .fields th, .fields td { border: none; padding: 2px 12px 2px 0; text-align: start; }
  .fields th { color: #595959; font-weight: normal; white-space: nowrap; }
  .fields td { word-break: break-word; }
  .number { text-align: end; white-space: nowrap; }
  .mail-body { border-top: 1px solid #ddd; padding-top: 16px; }
  .card, .slide { border: 1px solid #ddd; border-radius: 6px; padding: 12px 16px; margin-bottom: 16px; }
  .card h2, .slide h2 { margin-top: 0; }
  .slide-number { float: right; color: #595959; }
  .slide img { display: block; max-height: 480px; margin: 8px 0; }
  .hljs-comment, .hljs-quote, .hljs-meta { color: #5f6b7a; }
  .hljs-keyword, .hljs-selector-tag, .hljs-literal, .hljs-name, .hljs-tag { color: #0b4fa8; }
  .hljs-attr, .hljs-attribute, .hljs-variable, .hljs-property, .hljs-type { color: #8a3b00; }
  .hljs-string, .hljs-regexp, .hljs-addition { color: #1a6b2d; }
  .hljs-number, .hljs-symbol, .hljs-bullet { color: #7a1fa2; }
  .hljs-title, .hljs-section, .hljs-built_in { color: #6a3d9a; }
  .hljs-deletion { color: #b3261e; }
</style>`;

/** HTML для документа или текста; показывается в iframe без скриптов */
export async function previewHTML(kind: PreviewKind, filename: string, content: Blob, mimeType?: string | null): Promise<string> {
  let format = previewFormat(filename, mimeType ?? content.type);
  if (!content.size) {
    throw new UserError(gt`This file is empty.`);
  }
  let body = kind == "text"
    ? await textBody(format, new Uint8Array(await content.arrayBuffer()))
    : await documentBody(format, content);
  if (!/<img\s/i.test(body) && !body.replace(/<style[^]*?<\/style>|<[^>]*>/gi, "").trim()) {
    throw new UserError(gt`This file has no text to show.`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${kDocumentCSP}${kDocumentStyle}</head><body>${body}</body></html>`;
}

async function textBody(format: string, bytes: Uint8Array): Promise<string> {
  let language = textLanguage(format);
  let text = language == "xml" ? decodeMarkup(bytes) : decodeText(bytes);
  let note = "";
  // Построчный JSON (jsonl) не форматируем: в нём каждая строка: отдельная запись
  let formatter = language == "xml" && !["svelte", "vue", "dtd"].includes(format) ? formatXML
    : language == "json" && format != "jsonl" && format != "ndjson" ? formatJSON : null;
  if (formatter && text.length <= kMaxFormatChars && text.trim()) {
    let formatted = formatter(text);
    if (formatted == null) {
      note = `<p class="note">${escapeHTML(gt`This file contains errors and is shown as is.`)}</p>`;
    }
    text = formatted ?? text;
  }
  return `${note}<pre>${await highlight(text, language)}</pre>`;
}

/** Подсветка синтаксиса; библиотека загружается при первом просмотре */
async function highlight(text: string, language: string): Promise<string> {
  if (!language || text.length > kMaxHighlightChars) {
    return escapeHTML(text);
  }
  try {
    let { common, createLowlight } = await import("lowlight");
    lowlight ??= createLowlight(common);
    return nodesToHTML(lowlight.highlight(language, text).children);
  } catch (ex) {
    console.error(ex); // без подсветки текст всё равно нужно показать
    return escapeHTML(text);
  }
}
let lowlight: ReturnType<typeof import("lowlight").createLowlight>;

interface HighlightNode { type: string; value?: string; properties?: Record<string, unknown>; children?: HighlightNode[] }

function nodesToHTML(nodes: HighlightNode[]): string {
  return nodes.map(node => node.type == "text"
    ? escapeHTML(node.value)
    : `<span class="${escapeAttr([node.properties?.className].flat().join(" "))}">${nodesToHTML(node.children ?? [])}</span>`).join("");
}

async function documentBody(format: string, content: Blob): Promise<string> {
  let buffer = await content.arrayBuffer();
  let bytes = new Uint8Array(buffer);
  switch (realOfficeFormat(format, bytes)) {
    case "docx": case "docm": case "dotx": return disableLinks(await docxToHTML(content));
    case "doc": case "dot": return docToHTML(bytes);
    case "odt": case "ott": return disableLinks(await odtToHTML(content));
    case "rtf": return rtfToHTML(bytes);
    case "xlsx": case "xlsm": case "xltx": return await xlsxToHTML(content);
    case "xls": case "xlt": return await xlsToHTML(content);
    case "ods": case "ots": return await odsToHTML(content);
    case "pptx": case "pptm": case "ppsx": case "potx": return await pptxToHTML(content);
    case "odp": return disableLinks(await odpToHTML(content));
    case "csv": return csvBody(decodeText(bytes));
    case "tsv": return csvBody(decodeText(bytes), "\t");
    case "md": case "markdown": return await markdownBody(decodeText(bytes));
    case "html": case "htm": case "xhtml": return inertHTML(decodeMarkup(bytes));
    case "eml": return await emlToHTML(bytes);
    case "msg": return msgToHTML(bytes);
    case "ics": case "ical": case "ifb": return icsToHTML(bytes);
    case "vcf": case "vcard": return vcfToHTML(bytes);
    case "zip": return zipToHTML(buffer);
    default: throw new Error("Unsupported format: " + format);
  }
}

const kOfficeFormats = ["doc", "dot", "docx", "docm", "dotx", "rtf", "xls", "xlt", "xlsx", "xlsm", "xltx", "pptx", "pptm", "ppsx", "potx"];

/** Настоящий формат документа Office. Расширение часто врёт: банки и 1С сохраняют HTML и CSV как .xls,
 * а RTF и .docx: как .doc. Word и Excel такое открывают, поэтому и мы смотрим на содержимое. */
function realOfficeFormat(format: string, bytes: Uint8Array): string {
  if (!kOfficeFormats.includes(format)) {
    return format;
  }
  if (isRTF(bytes)) {
    return "rtf";
  }
  let compound = openCompoundFile(bytes);
  if (compound) {
    let names = compound.children(compound.entries[0]).map(entry => entry.name); // без вложенных документов
    if (names.includes("EncryptedPackage")) {
      throw new UserError(gt`This file is password-protected.`);
    }
    return names.includes("WordDocument") ? "doc" : names.includes("Workbook") || names.includes("Book") ? "xls" : format;
  }
  if (bytes[0] == 0x50 && bytes[1] == 0x4B) { // PK
    let names = listZipEntries(bytes.buffer as ArrayBuffer, 1000).entries.map(entry => entry.name);
    return names.includes("word/document.xml") ? "docx"
      : names.includes("xl/workbook.xml") ? "xlsx"
      : names.includes("ppt/presentation.xml") ? "pptx"
      : format;
  }
  if (format == "doc" || format == "xls") {
    let start = decodeMarkup(bytes.subarray(0, 4096));
    if (/<(html|table|body|meta)[\s>]/i.test(start)) {
      return "html";
    }
    if (format == "xls" && !/[\x00-\x08]/.test(start) && !start.trimStart().startsWith("<")) {
      return "csv";
    }
  }
  return format;
}

function csvBody(text: string, delimiter?: string): string {
  let table = parseCSV(text, delimiter);
  return table
    ? (table.truncated ? truncatedNote() : "") + rowsToHTML(table.rows)
    : `<pre>${escapeHTML(text)}</pre>`;
}

/** HTML внутри Markdown не выполняется, а показывается текстом */
async function markdownBody(text: string): Promise<string> {
  let { default: markdownit } = await import("markdown-it");
  return inertHTML(markdownit({ html: false, linkify: false }).render(text));
}

/** Ссылка из вложения открыла бы сайт прямо в окне просмотра, под видом документа */
function disableLinks(html: string): string {
  return html.replace(/<a href=/g, "<a title=");
}

/** HEIC и TIFF Chromium не показывает. На macOS и Windows картинку переводит в другой формат система.
 * @returns Картинка и число страниц в файле (показывается первая) */
export async function systemImage(attachment: Attachment): Promise<{ image: Blob, pages: number }> {
  let bytes = new Uint8Array(await attachment.content.arrayBuffer());
  let dataURL = await appGlobal.remoteApp.convertImageForPreview(bytes, previewFormat(attachment.filename, attachment.mimeType));
  if (!dataURL) {
    throw new Error("The system cannot show this image");
  }
  return { image: await dataURLToBlob(dataURL), pages: tiffPageCount(bytes) };
}

/** Масштаб документа или текста. CSS zoom на самом iframe Chromium не отрисовывает,
 * поэтому масштаб — стилем внутри документа: текст остаётся чётким и переносится по ширине окна. */
export function documentZoomHTML(html: string, zoom: number): string {
  if (zoom == 1) {
    return html;
  }
  return html.replace("</head>", `<style>html { zoom: ${zoom}; }</style></head>`);
}

/** Байты вложения: из письма, с диска или уже в памяти. Без байтов — `content` пуст. */
export async function loadAttachmentContent(attachment: Attachment): Promise<Attachment> {
  let loaded = await attachment.load();
  if (!loaded.content && loaded.storage) {
    await loaded.read(); // файл чата уже на диске
  }
  return loaded;
}

/** Картинки того же письма или сообщения чата, между которыми листает просмотр.
 * Скрытые (cid-картинки текста письма, подписи) не входят, открытая входит всегда. */
export function imageGallery(attachment: Attachment): Attachment[] {
  if (previewKind(attachment.filename, attachment.mimeType) != "image") {
    return [attachment];
  }
  let all = attachment.message?.attachments?.contents ?? [];
  let images = all.filter(other => other == attachment ||
    (!other.hidden && previewKind(other.filename, other.mimeType) == "image"));
  return images.includes(attachment) ? images : [attachment];
}

/** Кладёт картинку в буфер обмена. Буфер принимает только PNG, поэтому JPEG, GIF и прочие перерисовываются.
 * У GIF копируется первый кадр. */
export async function copyImageToClipboard(content: Blob): Promise<void> {
  let png = content.type == "image/png" ? content : await convertToPNG(content);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

async function convertToPNG(content: Blob): Promise<Blob> {
  if (content.type == "image/svg+xml") {
    return await svgToPNG(content);
  }
  let bitmap = await createImageBitmap(content);
  try {
    let canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    bitmap.close();
  }
}

/** SVG `createImageBitmap` не принимает; внутри <img> его скрипты не выполняются */
async function svgToPNG(content: Blob): Promise<Blob> {
  let url = URL.createObjectURL(content);
  try {
    let img = new Image();
    img.src = url;
    await img.decode();
    let canvas = new OffscreenCanvas(img.naturalWidth || 1, img.naturalHeight || 1);
    canvas.getContext("2d").drawImage(img, 0, 0);
    return await canvas.convertToBlob({ type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Открывает окно предпросмотра над приложением.
 * @param gallery Вложения, между которыми можно листать; по умолчанию — картинки того же сообщения
 * @param showUnsupported Для неподдерживаемого или недоступного файла показать окно с пояснением, а не открывать внешнее приложение */
export async function previewAttachment(attachment: Attachment, gallery?: Attachment[], showUnsupported = false): Promise<void> {
  let loaded = await loadAttachmentContent(attachment);
  let kind = previewKind(loaded.filename, loaded.mimeType);
  if (!showUnsupported && (!kind || !loaded.content)) {
    await loaded.openOSApp();
    return;
  }
  gallery = (gallery ?? imageGallery(attachment)).map(item => item == attachment ? loaded : item);
  let dialog: Record<string, any>;
  dialog = mount(AttachmentPreview, {
    target: document.body,
    props: {
      attachment: loaded,
      kind,
      gallery,
      onClose: () => queueMicrotask(() => unmount(dialog)),
    },
  });
}

if (import.meta.env.VITE_JACKDAW_UI_TEST == "1") {
  // Автопроверка интерфейса (desktop/scripts/ui-test): открыть просмотр для файлов, как вложения одного письма
  (globalThis as any).jdPreviewFiles = async (files: File[], index = 0) => {
    let message: any = { attachments: new ArrayColl<Attachment>() };
    for (let file of files) {
      let attachment = new Attachment();
      attachment.fromFile(file);
      attachment.message = message;
      message.attachments.add(attachment);
    }
    await previewAttachment(message.attachments.get(index));
  };
  // Карточки вложений письма в углу окна: выделение, двойной клик, Enter, копирование
  (globalThis as any).jdAttachmentCards = async (files: File[]) => {
    let { default: AttachmentsUI } = await import("../Message/AttachmentsUI.svelte");
    let message: any = { attachments: new ArrayColl<Attachment>() };
    for (let file of files) {
      let attachment = new Attachment();
      attachment.fromFile(file);
      attachment.message = message;
      message.attachments.add(attachment);
    }
    let host = document.createElement("div");
    host.id = "jd-cards";
    host.style.cssText = "position:fixed;left:200px;top:60px;width:600px;z-index:5;background:#fff";
    document.body.append(host);
    mount(AttachmentsUI, { target: host, props: { attachments: message.attachments } });
  };

}
