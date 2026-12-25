import { escapeHTML } from "../../../logic/Files/FileType/htmlHelper";
import { bytesToBase64, inertHTML } from "../../../logic/Files/FileType/inertHTML";
import { decodeMarkup, decodeText } from "../../../logic/Files/FileType/TextEncoding";
import { parseOutlookMessage } from "../../../logic/Files/FileType/OutlookMessage";
import { isRTF, rtfToHTML } from "../../../logic/Files/FileType/RTF";
import { listZipEntries } from "../../../logic/Files/FileType/ZIP";
import { ICalParser, type ICalContainer, type ICalEntry } from "../../../logic/Calendar/ICal/ICalParser";
import { parseDate } from "../../../logic/Calendar/ICal/ICalToEvent";
import { fileSize } from "../../Files/file";
import { getUILocale, gt } from "../../../l10n/l10n";
import PostalMIME, { type Address } from "postal-mime";

/** Письма, события, контакты и архивы из вложений: показываем содержимое, ничего не импортируя */

const kMaxZipEntries = 2000;
const kMaxCards = 300;
const kMaxInlineImagesBytes = 15 * 1024 * 1024;

type Row = [label: string, value: string | null | undefined];

function rowsHTML(rows: Row[]): string {
  let html = rows.filter(([_label, value]) => value?.trim())
    .map(([label, value]) => `<tr><th>${escapeHTML(label)}</th><td>${escapeHTML(value.trim())}</td></tr>`).join("");
  return html ? `<table class="fields">${html}</table>` : "";
}

function dateTime(date: Date | null, dateOnly = false): string {
  if (!date || isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString(getUILocale(), dateOnly ? { dateStyle: "full" } : { dateStyle: "full", timeStyle: "short" });
}

// Письма

function mailHTML(rows: Row[], attachments: string[], body: string): string {
  return rowsHTML([...rows, [gt`Attachments`, attachments.join("\n")]]) + `<div class="mail-body">${body}</div>`;
}

function plainTextHTML(text: string): string {
  return `<pre>${escapeHTML(text)}</pre>`;
}

function addressText(address: Address): string {
  return address.group
    ? address.group.map(addressText).join(", ")
    : address.name && address.address ? `${address.name} <${address.address}>` : address.address || address.name || "";
}

export async function emlToHTML(bytes: Uint8Array): Promise<string> {
  let mail = await new PostalMIME().parse(bytes);
  if (!mail.headers.length) {
    throw new Error("Not an email message");
  }
  let images = new Map<string, string>();
  let budget = kMaxInlineImagesBytes;
  for (let attachment of mail.attachments) {
    let content = attachment.content as ArrayBuffer;
    let id = attachment.contentId?.replace(/^<|>$/g, "");
    if (id && /^image\/(png|jpeg|gif|webp|bmp)$/i.test(attachment.mimeType) && content.byteLength <= budget) {
      budget -= content.byteLength;
      images.set(id, `data:${attachment.mimeType};base64,${bytesToBase64(new Uint8Array(content))}`);
    }
  }
  let addresses = (list?: Address[]) => (list ?? []).map(addressText).join(", ");
  return mailHTML([
    [gt`Subject`, mail.subject],
    [gt`From`, mail.from && addressText(mail.from)],
    [gt`To`, addresses(mail.to)],
    [gt`CC`, addresses(mail.cc)],
    [gt`Date`, mail.date && dateTime(new Date(mail.date))],
  ],
  mail.attachments.filter(attachment => !images.has(attachment.contentId?.replace(/^<|>$/g, "")))
    .map(attachment => `${attachment.filename || attachment.mimeType} (${fileSize((attachment.content as ArrayBuffer).byteLength)})`),
  mail.html ? inertHTML(mail.html, images) : plainTextHTML(mail.text ?? ""));
}

export function msgToHTML(bytes: Uint8Array): string {
  let mail = parseOutlookMessage(bytes);
  let body = mail.html ? inertHTML(typeof mail.html == "string" ? mail.html : decodeMarkup(mail.html))
    : mail.text?.trim() ? plainTextHTML(mail.text)
    : mail.rtf && isRTF(mail.rtf) ? rtfToHTML(mail.rtf) : "";
  return mailHTML([
    [gt`Subject`, mail.subject],
    [gt`From`, mail.from],
    [gt`To`, mail.to],
    [gt`CC`, mail.cc],
    [gt`Date`, dateTime(mail.date)],
  ], mail.attachments, body);
}

// События и контакты

/** vCard 2.1 с телефонов: `NAME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D0=98`, длинные строки кончаются на `=` */
function joinQuotedPrintable(text: string): string {
  let lines: string[] = [];
  let continues = false;
  for (let line of text.split(/\r?\n/)) {
    if (continues) {
      lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1) + line.trimStart();
    } else {
      lines.push(line);
    }
    let last = lines[lines.length - 1];
    continues = last.endsWith("=") && /^[^:]*QUOTED-PRINTABLE/i.test(last);
  }
  return lines.filter(line => line.trim()).join("\n");
}

function entryText(entry: ICalEntry | undefined): string {
  if (!entry) {
    return "";
  }
  if (!/^[^:]*QUOTED-PRINTABLE/i.test(entry.line)) {
    return entry.value;
  }
  let bytes: number[] = [];
  let encoded = entry.value;
  for (let i = 0; i < encoded.length; i++) {
    let hex = encoded[i] == "=" ? /^[0-9a-f]{2}/i.exec(encoded.slice(i + 1, i + 3))?.[0] : null;
    if (hex) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(...new TextEncoder().encode(encoded[i]));
    }
  }
  return decodeText(new Uint8Array(bytes), entry.properties.charset);
}

function parseICal(bytes: Uint8Array): ICalParser {
  return new ICalParser(joinQuotedPrintable(decodeText(bytes)).trim());
}

function cards<T>(items: T[], render: (item: T) => string): string {
  let html = items.slice(0, kMaxCards).map(item => `<section class="card">${render(item)}</section>`).join("");
  return (items.length > kMaxCards ? truncatedNote() : "") + html;
}

export function truncatedNote(): string {
  return `<p class="note">${escapeHTML(gt`Only the beginning is shown. Open the file in another app to see all of it.`)}</p>`;
}

export function icsToHTML(bytes: Uint8Array): string {
  let calendar = parseICal(bytes);
  let items = [...calendar.containers.vevent ?? [], ...calendar.containers.vtodo ?? []];
  if (!calendar.containers.vcalendar) {
    throw new Error("Not an iCalendar file");
  }
  let person = (entry: ICalEntry) => {
    let address = entry.value.replace(/^mailto:/i, "");
    return entry.properties.cn && entry.properties.cn != address ? `${entry.properties.cn} <${address}>` : address;
  };
  let when = (entry: ICalEntry | undefined, isEnd = false) => {
    if (!entry) {
      return "";
    }
    let isDay = entry.value.length == 8;
    let date = parseDate(entry)[0];
    if (date && isDay && isEnd) {
      date.setDate(date.getDate() - 1); // конец события на целый день: следующий день после него
    }
    return dateTime(date, isDay) || entry.value;
  };
  return cards(items, ({ entries }: ICalContainer) => `<h2>${escapeHTML(entryText(entries.summary?.[0]))}</h2>` + rowsHTML([
    [gt`Start`, when(entries.dtstart?.[0])],
    [gt`End`, when(entries.dtend?.[0] ?? entries.due?.[0], !!entries.dtend)],
    [gt`Location`, entryText(entries.location?.[0])],
    [gt`Organizer`, entries.organizer && person(entries.organizer[0])],
    [gt`Participants`, entries.attendee?.map(person).join("\n")],
    [gt`Description`, entryText(entries.description?.[0])],
  ]));
}

export function vcfToHTML(bytes: Uint8Array): string {
  let contacts = parseICal(bytes).containers.vcard;
  if (!contacts) {
    throw new Error("Not a vCard file");
  }
  let all = (entries?: ICalEntry[]) => entries?.map(entryText).map(value => value.replace(/^(mailto|tel):/i, "")).join("\n");
  let parts = (entry?: ICalEntry) => entryText(entry).split(";").map(part => part.trim()).filter(Boolean);
  return cards(contacts, ({ entries }: ICalContainer) => {
    let name = entryText(entries.fn?.[0]) || parts(entries.n?.[0]).reverse().join(" ");
    return `<h2>${escapeHTML(name)}</h2>` + rowsHTML([
      [gt`Email *=> field in a contact card`, all(entries.email)],
      [gt`Phone`, all(entries.tel)],
      [gt`Company`, parts(entries.org?.[0]).join(", ")],
      [gt`Position *=> job title in a contact card`, all(entries.title)],
      [gt`Address`, entries.adr?.map(entry => parts(entry).join(", ")).join("\n")],
      [gt`Website`, all(entries.url)],
      [gt`Notes`, all(entries.note)],
    ]);
  });
}

// Архивы

export function zipToHTML(buffer: ArrayBuffer): string {
  let { entries, truncated } = listZipEntries(buffer, kMaxZipEntries);
  let files = entries.filter(entry => !entry.isDirectory);
  let html = files.map(entry => `<tr><td>${escapeHTML(entry.name)}</td><td class="number">${escapeHTML(fileSize(entry.size))}</td>` +
    `<td>${escapeHTML(entry.modified?.toLocaleString(getUILocale(), { dateStyle: "short", timeStyle: "short" }) ?? "")}</td></tr>`).join("");
  let notes = truncated ? truncatedNote() : "";
  if (entries.some(entry => entry.isEncrypted)) {
    notes += `<p class="note">${escapeHTML(gt`This file is password-protected.`)}</p>`;
  }
  return notes + (html ? `<table><tr><th>${escapeHTML(gt`Name`)}</th><th>${escapeHTML(gt`Size`)}</th>` +
    `<th>${escapeHTML(gt`Date`)}</th></tr>${html}</table>` : "");
}
