// @vitest-environment happy-dom

// app first, to resolve the import cycle around Abstract/Account.ts
import "../../../../logic/app";
import { previewHTML, previewKind } from "../../../../frontend/Mail/Attachments/attachmentPreview";
import { needsSystemImage, previewFormat } from "../../../../frontend/Mail/Attachments/previewFormats";
import { decodeText, decodeMarkup } from "../../../../logic/Files/FileType/TextEncoding";
import { formatXML } from "../../../../logic/Files/FileType/XMLText";
import { formatJSON } from "../../../../logic/Files/FileType/JSONText";
import { parseCSV } from "../../../../logic/Files/FileType/CSV";
import { kMaxRows } from "../../../../logic/Files/FileType/MSExcel";
import { kMaxUnpackedBytes, readZipEntryBytes } from "../../../../logic/Files/FileType/ZIP";
import { decompressRTF } from "../../../../logic/Files/FileType/OutlookMessage";
import { tiffPageCount } from "../../../../logic/Files/FileType/TIFF";
import AdmZip from "adm-zip";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, test, vi } from "vitest";

// В happy-dom DOMPurify не работает (пропускает <script>). Здесь проверяем настройки очистки и то, что делаем
// после неё; саму очистку: в настоящем Chromium, на собранной программе.
const sanitize = vi.hoisted(() => vi.fn((html: string, _config: Record<string, any>) => html));
vi.mock("dompurify", () => ({ default: Object.assign(() => ({ sanitize }), { sanitize, addHook: () => undefined }) }));

const encoder = new TextEncoder();
const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", name)));

function win1251(text: string): Uint8Array {
  return Uint8Array.from(text, char => {
    let code = char.charCodeAt(0);
    return code >= 0x410 && code <= 0x44F ? code - 0x350 : code;
  });
}

function utf16le(text: string): Uint8Array {
  return new Uint8Array(new Uint16Array(Array.from(text, char => char.charCodeAt(0))).buffer);
}

function zip(entries: Record<string, string | Uint8Array>): Uint8Array {
  let archive = new AdmZip();
  for (let [name, content] of Object.entries(entries)) {
    archive.addFile(name, Buffer.from(content as string));
  }
  return new Uint8Array(archive.toBuffer());
}

/** Тело страницы предпросмотра, без наших стилей */
async function body(filename: string, content: string | Uint8Array, mimeType = "application/octet-stream"): Promise<string> {
  let html = await previewHTML(previewKind(filename, mimeType), filename, new Blob([content as BlobPart]), mimeType);
  return html.slice(html.indexOf("<body>") + 6, html.lastIndexOf("</body>"));
}

/** Видимый текст, без тегов подсветки */
async function text(filename: string, content: string | Uint8Array, mimeType?: string): Promise<string> {
  return (await body(filename, content, mimeType)).replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** Минимальный контейнер OLE: папки и потоки, все потоки в обычных секторах */
function compoundFile(tree: Record<string, Uint8Array | Record<string, Uint8Array>>): Uint8Array {
  const kSector = 512;
  interface Entry { name: string, type: number, data?: Uint8Array, child: number, right: number, start: number }
  let entries: Entry[] = [{ name: "Root Entry", type: 5, child: 0xFFFFFFFF, right: 0xFFFFFFFF, start: 0xFFFFFFFE }];
  let add = (items: Record<string, any>, parent: Entry) => {
    let previous: Entry | null = null;
    for (let [name, value] of Object.entries(items)) {
      let isStream = value instanceof Uint8Array;
      let entry: Entry = { name, type: isStream ? 2 : 1, data: isStream ? value : undefined, child: 0xFFFFFFFF, right: 0xFFFFFFFF, start: 0 };
      let index = entries.push(entry) - 1;
      previous ? previous.right = index : parent.child = index;
      previous = entry;
      isStream || add(value, entry);
    }
  };
  add(tree, entries[0]);
  let fat: number[] = [0xFFFFFFFD]; // сектор 0: сама FAT
  let sectors: Uint8Array[] = [];
  let store = (data: Uint8Array) => {
    let start = fat.length;
    let count = Math.max(1, Math.ceil(data.length / kSector));
    for (let i = 0; i < count; i++) {
      let sector = new Uint8Array(kSector);
      sector.set(data.subarray(i * kSector, (i + 1) * kSector));
      sectors.push(sector);
      fat.push(i == count - 1 ? 0xFFFFFFFE : start + i + 1);
    }
    return start;
  };
  for (let entry of entries) {
    entry.start = entry.data ? store(entry.data) : entry.start;
  }
  let directory = new Uint8Array(entries.length * 128);
  let dir = new DataView(directory.buffer);
  entries.forEach((entry, i) => {
    directory.set(utf16le(entry.name), i * 128);
    dir.setUint16(i * 128 + 64, entry.name.length * 2 + 2, true);
    directory[i * 128 + 66] = entry.type;
    dir.setUint32(i * 128 + 68, 0xFFFFFFFF, true);
    dir.setUint32(i * 128 + 72, entry.right, true);
    dir.setUint32(i * 128 + 76, entry.child, true);
    dir.setUint32(i * 128 + 116, entry.start, true);
    dir.setUint32(i * 128 + 120, entry.data?.length ?? 0, true);
  });
  let directoryStart = store(directory);
  let result = new Uint8Array(kSector * (2 + sectors.length));
  let header = new DataView(result.buffer);
  result.set([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
  header.setUint16(0x1E, 9, true);
  header.setUint16(0x20, 6, true);
  header.setUint32(0x30, directoryStart, true);
  header.setUint32(0x38, 0, true); // граница мини-потока 0: мелких потоков нет
  header.setUint32(0x3C, 0xFFFFFFFE, true);
  header.setUint32(0x44, 0xFFFFFFFE, true);
  for (let i = 0; i < 109; i++) {
    header.setUint32(0x4C + i * 4, i ? 0xFFFFFFFF : 0, true);
  }
  for (let i = 0; i < kSector / 4; i++) {
    header.setUint32(kSector + i * 4, fat[i] ?? 0xFFFFFFFF, true);
  }
  sectors.forEach((sector, i) => result.set(sector, kSector * (2 + i)));
  return result;
}

describe("определение формата", () => {
  test.each([
    ["invoice.xml", "application/octet-stream"], ["invoice.XML", ""], ["invoice", "text/xml"],
    ["invoice", "application/xml; charset=utf-8"], ["feed", "application/atom+xml"], ["data.xml", "text/plain"],
  ])("XML: %s %s", (name, mime) => {
    expect(previewKind(name, mime)).toBe("text");
    expect(previewFormat(name, mime)).toBe("xml");
  });

  test("виды файлов", () => {
    let kinds = (names: string) => new Set(names.split(" ").map(name => previewKind("file." + name, "application/octet-stream")));
    expect(kinds("json yaml yml ini log txt sql py ts sh bat svelte toml")).toEqual(new Set(["text"]));
    expect(kinds("doc docx odt rtf xls xlsx ods csv tsv pptx odp md html eml msg ics vcf zip")).toEqual(new Set(["document"]));
    expect(kinds("png jpg svg avif heic tif tiff")).toEqual(new Set(["image"]));
    expect(kinds("mp3 m4a wav ogg flac")).toEqual(new Set(["audio"]));
    expect(kinds("mp4 webm mov")).toEqual(new Set(["video"]));
    expect(kinds("exe dmg rar 7z bin constructor")).toEqual(new Set([null]));
  });

  test("имя без расширения не принимается за расширение", () => {
    expect(previewKind("r", "image/png")).toBe("image");
    expect(previewKind("go", "application/octet-stream")).toBe(null);
    expect(previewKind(null, null)).toBe(null);
    expect(previewKind("README", "")).toBe("text");
    expect(previewKind("stream.ts", "video/mp2t")).toBe(null);
  });

  test("HEIC и TIFF готовит система, остальное: Chromium", () => {
    expect(needsSystemImage("IMG_1.HEIC", "")).toBe(true);
    expect(needsSystemImage("scan", "image/tiff")).toBe(true);
    expect(needsSystemImage("photo.jpg", "image/jpeg")).toBe(false);
  });
});

describe("кодировка", () => {
  const xml = (encoding: string) => `<?xml version="1.0" encoding="${encoding}"?><a>Москва</a>`;

  test("XML в Windows-1251, KOI8-R, UTF-16 и UTF-8", () => {
    expect(decodeMarkup(win1251(xml("windows-1251")))).toContain("Москва");
    let koi8 = new Uint8Array([...encoder.encode('<?xml version="1.0" encoding="koi8-r"?><a>'), 0xED, 0xCF, 0xD3, 0xCB, 0xD7, 0xC1, ...encoder.encode("</a>")]);
    expect(decodeMarkup(koi8)).toContain("Москва");
    expect(decodeMarkup(new Uint8Array([0xFF, 0xFE, ...utf16le(xml("utf-16"))]))).toContain("Москва");
    expect(decodeMarkup(utf16le(xml("utf-16")))).toContain("Москва"); // без BOM
    expect(decodeMarkup(encoder.encode(xml("utf-8")))).toContain("Москва");
  });

  test("файл пересохранён в UTF-8, а объявление старое", () => {
    expect(decodeMarkup(encoder.encode(xml("windows-1251")))).toContain("Москва");
  });

  test("незнакомая кодировка в объявлении не мешает", () => {
    expect(decodeMarkup(win1251(xml("no-such-encoding")))).toContain("Москва");
  });

  test("обычный текст не принимается за UTF-16", () => {
    expect(decodeText(encoder.encode("ab"))).toBe("ab");
    expect(decodeText(encoder.encode("Привет, мир!"))).toBe("Привет, мир!");
  });
});

describe("XML", () => {
  test("отступы, смешанное содержимое и CDATA", () => {
    expect(formatXML('<?xml version="1.0"?><a x="1>2"><b>текст</b><c/><d>раз <i>два</i> три</d><e><![CDATA[<x>]]></e><f></f></a>')).toBe(
      '<?xml version="1.0"?>\n<a x="1>2">\n  <b>текст</b>\n  <c/>\n  <d>раз <i>два</i> три</d>\n  <e><![CDATA[<x>]]></e>\n  <f></f>\n</a>');
  });

  test("показывается в просмотре с подсветкой", async () => {
    let html = await body("invoice.xml", "<a><b>1</b></a>");
    expect(html).toContain("hljs-");
    expect(await text("invoice.xml", "<a><b>1</b></a>")).toBe("<a>\n  <b>1</b>\n</a>");
  });

  test("сущности и DTD не раскрываются", async () => {
    let evil = '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd"><!ENTITY y "&x;&x;">]><a>&y;&x;</a>';
    expect(await text("evil.xml", evil)).toBe('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd"><!ENTITY y "&x;&x;">]>\n<a>&y;&x;</a>');
  });

  test("повреждённый XML показан как есть, с пояснением", async () => {
    for (let broken of ["<a><b></a>", "<a", "<a><!-- ", "просто текст", '<a b="></a>', "</a>"]) {
      expect(formatXML(broken)).toBe(null);
      let html = await body("broken.xml", broken);
      expect(html).toContain('class="note"');
      expect(await text("broken.xml", broken)).toContain(broken);
    }
  });

  test("глубокая вложенность не роняет разбор", () => {
    let depth = 50_000;
    let result = formatXML("<a>".repeat(depth) + "</a>".repeat(depth));
    expect(result.length).toBeLessThan(depth * 2 * 90);
  });
});

describe("текст", () => {
  test("JSON: отступы, длинные числа и повторы ключей сохраняются", () => {
    expect(formatJSON('{"a":12345678901234567890,"a":[1,{}, []],"b":"x,\\"{y}"}')).toBe(
      '{\n  "a": 12345678901234567890,\n  "a": [\n    1,\n    {},\n    []\n  ],\n  "b": "x,\\"{y}"\n}');
    expect(formatJSON("{a:1}")).toBe(null);
  });

  test("повреждённый JSON показан как есть", async () => {
    expect(await body("broken.json", '{"a":')).toContain('class="note"');
    expect(await text("broken.json", '{"a":')).toContain('{"a":');
  });

  test.each([["a.yaml", "key: значение"], ["a.ini", "[main]\nkey=1"], ["a.log", "2026-01-01 <error>"], ["a.sql", "SELECT 1 FROM t;"],
    ["a.py", "def f(): pass"], ["a.html.txt", "<script>alert(1)</script>"], ["a.jsonl", '{"a":1}\n{"a":2}']])("%s", async (name, content) => {
    expect(await text(name, content)).toBe(content);
    expect(await body(name, content)).not.toContain("<script");
  });

  test("пустой файл: понятная ошибка, а не пустое окно", async () => {
    await expect(body("a.xml", "")).rejects.toThrow("This file is empty.");
    await expect(body("a.txt", "  \n")).rejects.toThrow("This file has no text to show.");
  });
});

describe("CSV и TSV", () => {
  test("разделитель, кавычки, переносы строк в ячейке", () => {
    expect(parseCSV('a;b\r\n"x;1";"с ""кавычкой""\nи переносом"\r\n').rows).toEqual([["a", "b"], ["x;1", 'с "кавычкой"\nи переносом']]);
    expect(parseCSV("sep=|\na|b,c").rows).toEqual([["a", "b,c"]]);
    expect(parseCSV("a,b,\n1,2,3").rows).toEqual([["a", "b", ""], ["1", "2", "3"]]);
  });

  test("таблица в просмотре, в том числе Windows-1251", async () => {
    expect(await body("a.csv", win1251("Город;Код\nМосква;77"))).toContain("<td>Москва</td><td>77</td>");
    expect(await body("a.tsv", "a\tb")).toContain("<td>a</td><td>b</td>");
  });

  test("одна колонка остаётся текстом, незакрытая кавычка не теряет данные", async () => {
    expect(await body("a.csv", "раз\nдва")).toContain("<pre>");
    expect(await text("a.csv", 'a,b\n"x,y')).toContain("x,y");
  });

  test("длинная таблица обрезается с пояснением", async () => {
    expect(parseCSV("a,b\n".repeat(kMaxRows)).truncated).toBe(false);
    expect(await body("a.csv", "a,b\n".repeat(kMaxRows + 1))).toContain('class="note"');
  });
});

describe("документы", () => {
  test("DOC: текст и таблица", async () => {
    let result = await text("договор.doc", fixture("sample.doc"));
    expect(result).toContain("Договор поставки");
    expect(result).toContain("100 €");
    expect(result).toContain("Кофе\t450");
  });

  test("DOC: обрезанный файл", async () => {
    await expect(body("a.doc", fixture("sample.doc").slice(0, 700))).rejects.toThrow();
    await expect(body("a.doc", new Uint8Array(2000))).rejects.toThrow();
  });

  test("RTF: форматирование, таблица и кириллица", async () => {
    let html = await body("a.rtf", fixture("sample.rtf"));
    expect(html).toContain("<b>жирным</b>");
    expect(html).toContain("Кофе");
    expect(html).toContain("100 €");
    expect(html).toContain("<table>");
    expect(await text("a.rtf", "{\\rtf1\\ansi\\ansicpg1251 \\'cc\\'ee\\'f1\\'ea\\'e2\\'e0 \\u1052?!{\\*\\unknown secret}{\\object secret}\\par}")).toBe("Москва М!");
  });

  test("RTF: обрезанный показывает то, что уцелело, чужой файл: ошибка", async () => {
    expect(await text("a.rtf", "{\\rtf1 Hello {\\b wor")).toBe("Hello wor");
    await expect(body("a.rtf", "not rtf")).rejects.toThrow("Not an RTF");
  });

  test("расширение врёт: RTF под видом .doc, XLSX, HTML и CSV под видом .xls", async () => {
    expect(await text("a.doc", "{\\rtf1 Hello}")).toBe("Hello");
    let xlsx = zip({
      "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Лист" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1"><v>42</v></c></row></sheetData></worksheet>',
    });
    expect(await body("a.xls", xlsx)).toContain("<td>42</td>");
    expect(await body("a.xls", "<html><body><table><tr><td>Счёт</td></tr></table></body></html>")).toContain("<td>Счёт</td>");
    expect(await body("a.xls", "a\tb\n1\t2")).toContain("<td>1</td><td>2</td>");
  });

  test("документ с паролем", async () => {
    await expect(body("a.docx", compoundFile({ EncryptedPackage: new Uint8Array(600) }))).rejects.toThrow("password-protected");
  });

  test("PPTX: порядок слайдов, заголовки, таблицы, картинки", async () => {
    let slide = (content: string) => `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld><p:spTree>${content}</p:spTree></p:cSld></p:sld>`;
    let html = await body("a.pptx", zip({
      "ppt/presentation.xml": '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId r:id="rId2"/><p:sldId r:id="rId1"/><p:sldId r:id="rId9"/></p:sldIdLst></p:presentation>',
      "ppt/_rels/presentation.xml.rels": '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>',
      "ppt/slides/slide1.xml": slide('<p:pic><a:blip r:embed="rId1"/></p:pic><a:tbl><a:tr><a:tc><a:p><a:t>Ячейка</a:t></a:p></a:tc></a:tr></a:tbl>'),
      "ppt/slides/_rels/slide1.xml.rels": '<Relationships><Relationship Id="rId1" Target="../media/image1.png"/></Relationships>',
      "ppt/media/image1.png": new Uint8Array([1, 2, 3]),
      "ppt/slides/slide2.xml": slide('<p:sp><p:nvPr><p:ph type="title"/></p:nvPr><p:txBody><a:p><a:r><a:t>Итоги &lt;года&gt;</a:t></a:r></a:p></p:txBody></p:sp>'),
    }));
    expect(html).toContain("<h2>Итоги &lt;года&gt;</h2>");
    expect(html).toContain("<td>Ячейка</td>");
    expect(html).toContain('src="data:image/png;base64,AQID"');
    expect(html.indexOf("Итоги")).toBeLessThan(html.indexOf("Ячейка"));
    expect(html.match(/class="slide"/g)).toHaveLength(3); // повреждённый слайд не мешает остальным
  });

  test("ODS и ODP", async () => {
    let ods = await body("a.ods", zip({ "content.xml": `<o:doc xmlns:o="o" xmlns:t="t" xmlns:x="x"><o:spreadsheet><t:table t:name="Лист"><t:table-row>
      <t:table-cell><x:p>Кофе</x:p></t:table-cell><t:table-cell t:number-columns-repeated="16000"/></t:table-row>
      <t:table-row t:number-rows-repeated="1048576"><t:table-cell/></t:table-row></t:table></o:spreadsheet></o:doc>` }));
    expect(ods).toBe("<h2>Лист</h2><table><tr><td>Кофе</td></tr></table>");
    let odp = await body("a.odp", zip({ "content.xml": '<o:doc xmlns:o="o" xmlns:d="d" xmlns:x="x"><d:page><d:frame><d:text-box><x:p>Слайд</x:p></d:text-box></d:frame></d:page></o:doc>' }));
    expect(odp).toContain("<p>Слайд</p>");
  });

  test.each(["docx", "xlsx", "pptx", "ods", "odp", "odt", "zip"])("повреждённый %s: ошибка", async ext => {
    await expect(body("a." + ext, "PK broken")).rejects.toThrow();
    await expect(body("a." + ext, zip({ "other.txt": "x" }).slice(0, 40))).rejects.toThrow();
  });
});

describe("HTML и Markdown безопасны", () => {
  test("HTML: ссылки не работают, внешние картинки не загружаются, формы вырезаются", async () => {
    let html = await body("a.html", `<html><body><p>Отчёт</p><img src="https://evil.test/pixel.png" alt="пиксель">
      <img src="data:image/png;base64,AQID"><a href="https://evil.test/login">войти</a></body></html>`);
    expect(html).toContain("Отчёт");
    expect(html).toContain("пиксель");
    expect(html).toContain('src="data:image/png;base64,AQID"');
    expect(html).toContain('title="https://evil.test/login"'); // куда вела ссылка, видно
    expect(html).not.toContain("href=");
    expect(html).not.toContain("pixel.png");
    let config = sanitize.mock.lastCall[1];
    expect(config.USE_PROFILES).toEqual({ html: true });
    expect(config.FORBID_TAGS).toEqual(expect.arrayContaining(["form", "input", "button", "svg"]));
  });

  test("страница предпросмотра запрещает всё внешнее", async () => {
    let html = await previewHTML("text", "a.txt", new Blob(["x"]));
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("img-src data:;");
  });

  test("Markdown: оформление есть, HTML внутри: текстом", async () => {
    let html = await body("a.md", "# Заголовок\n\n- раз\n\n<script>alert(1)</script>\n\n[сайт](https://evil.test) ![x](https://evil.test/x.png)");
    expect(html).toContain("<h1>Заголовок</h1>");
    expect(html).toContain("<li>раз</li>");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<img");
  });
});

describe("письма, события, контакты", () => {
  test("EML", async () => {
    let html = await body("a.eml", [
      "From: Anna <anna@example.com>", "To: ivan@example.com", "Subject: =?utf-8?B?0J7RgtGH0ZHRgg==?=", "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="b"', "", "--b", "Content-Type: text/html; charset=utf-8", "",
      '<p>Текст</p><img src="https://evil.test/x.png">', "--b", 'Content-Type: application/pdf; name="act.pdf"',
      'Content-Disposition: attachment; filename="act.pdf"', "Content-Transfer-Encoding: base64", "", "AQID", "--b--", ""].join("\r\n"));
    expect(html).toContain("Отчёт");
    expect(html).toContain("Anna &lt;anna@example.com&gt;");
    expect(html).toContain("act.pdf");
    expect(html).toContain("<p>Текст</p>");
    expect(html).not.toContain("evil.test");
    await expect(body("a.eml", "\r\n")).rejects.toThrow();
  });

  test("MSG: поля, тело, вложения; одноимённые поля получателей не путаются", async () => {
    let properties = new Uint8Array(32 + 16);
    let view = new DataView(properties.buffer);
    view.setUint32(32, 0x00390040, true);
    view.setBigUint64(40, (BigInt(Date.UTC(2026, 0, 15)) + 11644473600000n) * 10000n, true);
    let message = {
      "__recip_version1.0_#00000000": { "__substg1.0_0037001F": utf16le("чужая тема") },
      "__attach_version1.0_#00000000": { "__substg1.0_3707001F": utf16le("смета.xlsx") },
      "__properties_version1.0": properties,
      "__substg1.0_0037001F": utf16le("Тема письма"),
      "__substg1.0_0C1A001F": utf16le("Анна"),
      "__substg1.0_5D01001F": utf16le("anna@example.com"),
      "__substg1.0_0E04001F": utf16le("Иван"),
      "__substg1.0_1000001F": utf16le("Привет <Иван>"),
    };
    let result = await text("a.msg", compoundFile(message));
    for (let part of ["Тема письма", "Анна <anna@example.com>", "смета.xlsx", "Привет <Иван>", "2026"]) {
      expect(result).toContain(part);
    }
    expect(result).not.toContain("чужая тема");
    let html = await body("a.msg", compoundFile({ ...message, "__substg1.0_10130102": encoder.encode("<p>HTML</p>") }));
    expect(html).toContain("<p>HTML</p>");
    await expect(body("a.msg", compoundFile({ other: new Uint8Array(10) }))).rejects.toThrow("Not an Outlook message");
    await expect(body("a.msg", "мусор")).rejects.toThrow();
  });

  test("сжатый RTF из MSG: пример из [MS-OXRTFCP]", () => {
    let data = Uint8Array.from(("2d0000002b0000004c5a4675f1c5c7a703000a00726370673132354232 0af32068 656c0900 2062770 5b06c647d0a80 0fa0").replace(/ /g, "")
      .match(/../g), hex => parseInt(hex, 16));
    expect(new TextDecoder().decode(decompressRTF(data))).toBe("{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n");
    expect(decompressRTF(new Uint8Array(4))).toBe(null);
  });

  test("ICS", async () => {
    let ics = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "DTSTART:20260115T100000Z", "DTEND:20260115T110000Z", "SUMMARY:Встреча\\, важная",
      "LOCATION:Офис <1>", "ORGANIZER;CN=Анна:mailto:anna@example.com", "BEGIN:VALARM", "DESCRIPTION:не то", "END:VALARM", "END:VEVENT",
      "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20260201", "SUMMARY:Отпуск", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
    let result = await text("a.ics", ics);
    for (let part of ["Встреча, важная", "Офис <1>", "Анна <anna@example.com>", "January 15, 2026", "Отпуск"]) {
      expect(result).toContain(part);
    }
    expect(result).not.toContain("не то");
    await expect(body("a.ics", "мусор")).rejects.toThrow();
    await expect(body("a.ics", "BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR")).rejects.toThrow();
  });

  test("VCF: vCard 3.0 и quoted-printable с телефона", async () => {
    let result = await text("a.vcf", "BEGIN:VCARD\r\nFN:Анна\r\nTEL;TYPE=CELL:+7 900\r\nEMAIL:anna@example.com\r\nORG:Кофе;Отдел\r\nEND:VCARD\r\n" +
      "BEGIN:VCARD\r\nVERSION:2.1\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D0=98=D0=B2=\r\n=D0=B0=D0=BD\r\nEND:VCARD\r\n");
    for (let part of ["Анна", "+7 900", "anna@example.com", "Кофе, Отдел", "Иван"]) {
      expect(result).toContain(part);
    }
    await expect(body("a.vcf", "мусор")).rejects.toThrow();
  });
});

describe("архивы", () => {
  test("список файлов ZIP без распаковки", async () => {
    let result = await text("a.zip", zip({ "папка/отчёт.txt": "x".repeat(2048), "b.txt": "1" }));
    expect(result).toContain("папка/отчёт.txt");
    expect(result).toContain("2 KB");
    expect(result).toContain("b.txt");
  });

  test("zip-бомба останавливается, даже если размер в заголовке занижен", async () => {
    let chunk = deflateRawSync(Buffer.alloc(kMaxUnpackedBytes + 1024 * 1024), { level: 9 });
    let bomb = rawZip("word/document.xml", chunk, 10);
    await expect(readZipEntryBytes(bomb, "word/document.xml")).rejects.toThrow("too large");
  });
});

/** Архив из одной записи с заранее сжатыми данными и произвольным размером в заголовке */
function rawZip(name: string, compressed: Uint8Array, claimedSize: number): ArrayBuffer {
  let nameBytes = encoder.encode(name);
  let centralStart = 30 + nameBytes.length + compressed.length;
  let bytes = new Uint8Array(centralStart + 46 + nameBytes.length + 22);
  let view = new DataView(bytes.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(26, nameBytes.length, true);
  bytes.set(nameBytes, 30);
  bytes.set(compressed, 30 + nameBytes.length);
  view.setUint32(centralStart, 0x02014b50, true);
  view.setUint16(centralStart + 10, 8, true);
  view.setUint32(centralStart + 20, compressed.length, true);
  view.setUint32(centralStart + 24, claimedSize, true);
  view.setUint16(centralStart + 28, nameBytes.length, true);
  bytes.set(nameBytes, centralStart + 46);
  let end = centralStart + 46 + nameBytes.length;
  view.setUint32(end, 0x06054b50, true);
  view.setUint32(end + 12, 46 + nameBytes.length, true);
  view.setUint32(end + 16, centralStart, true);
  return bytes.buffer;
}

test("TIFF: число страниц, в том числе в повреждённом файле", () => {
  // Две пустые страницы: заголовок, IFD по смещению 8 → IFD по смещению 14
  let tiff = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 14, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect(tiffPageCount(tiff)).toBe(2);
  let loop = tiff.slice();
  loop[16] = 8; // вторая страница ссылается на первую
  expect(tiffPageCount(loop)).toBe(2);
  expect(tiffPageCount(tiff.slice(0, 12))).toBe(1);
  expect(tiffPageCount(new Uint8Array(3))).toBe(1);
});
