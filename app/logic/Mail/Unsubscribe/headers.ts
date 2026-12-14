/**
 * Отписка от рассылок по стандартным заголовкам: `List-Unsubscribe` (RFC 2369)
 * и `List-Unsubscribe-Post` (RFC 8058). По тексту письма ссылку не угадываем.
 */

export type UnsubscribeMethod =
  { kind: "oneClick", url: string, host: string } |
  { kind: "mailto", address: string, subject: string, body: string } |
  { kind: "browser", url: string, host: string };

/** Больше заголовков у настоящих писем не бывает */
const kMaxHeaderBytes = 256 * 1024;
const kMaxSubjectLength = 250;
const kMaxBodyLength = 2000;
/** Microsoft: SCL от 5 — спам */
const kSpamConfidenceLevel = 5;

/** Только блок заголовков MIME, без разбора всего письма. Имена в нижнем регистре. */
export function readHeaders(mime: Uint8Array): Map<string, string[]> {
  let head = new TextDecoder("utf-8").decode(mime.subarray(0, kMaxHeaderBytes));
  let end = head.search(/\r?\n\r?\n/);
  if (end >= 0) {
    head = head.slice(0, end);
  }
  let headers = new Map<string, string[]>();
  for (let line of head.replace(/\r?\n(?=[ \t])/g, "").split(/\r?\n/)) {
    let colon = line.indexOf(":");
    if (colon <= 0) {
      continue;
    }
    let name = line.slice(0, colon).trim().toLowerCase();
    let values = headers.get(name) ?? [];
    values.push(line.slice(colon + 1).trim());
    headers.set(name, values);
  }
  return headers;
}

function parseHTTPSLink(link: string): URL | null {
  try {
    let url = new URL(link);
    return url.protocol == "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** Только один получатель: `cc`, `bcc` и списки адресов из ссылки не берём */
function parseMailtoLink(link: string): UnsubscribeMethod | null {
  let match = link.match(/^mailto:([^?]*)(?:\?(.*))?$/i);
  if (!match) {
    return null;
  }
  try {
    let address = decodeURIComponent(match[1]).trim();
    if (!/^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/.test(address)) {
      return null;
    }
    let params = new Map<string, string>();
    for (let pair of (match[2] ?? "").split("&")) {
      let [key, ...value] = pair.split("=");
      // В mailto `+` — это плюс, а не пробел: URLSearchParams здесь не годится
      params.set(key.toLowerCase(), decodeURIComponent(value.join("=")));
    }
    return {
      kind: "mailto",
      address,
      subject: (params.get("subject") ?? "").replace(/[\r\n]+/g, " ").slice(0, kMaxSubjectLength),
      body: (params.get("body") ?? "").slice(0, kMaxBodyLength),
    };
  } catch {
    return null; // битое %-кодирование
  }
}

/**
 * Способ отписки: один клик (RFC 8058), иначе письмо, иначе страница в браузере.
 * Обычный http не используем: запрос виден и подменяем по дороге.
 */
export function chooseUnsubscribeMethod(headers: Map<string, string[]>): UnsubscribeMethod | null {
  let list = headers.get("list-unsubscribe")?.[0];
  if (!list) {
    return null;
  }
  // RFC 2369: каждая ссылка в угловых скобках; внутри бывают пробелы от переноса строк
  let links = [...list.matchAll(/<([^<>]*)>/g)].map(match => match[1].replace(/\s+/g, ""));
  let https = links.map(parseHTTPSLink).find(url => !!url);
  let oneClick = headers.get("list-unsubscribe-post")?.[0]?.replace(/\s+/g, "").toLowerCase() ==
    "list-unsubscribe=one-click";
  if (https && oneClick) {
    return { kind: "oneClick", url: https.href, host: https.hostname };
  }
  for (let link of links) {
    let mailto = parseMailtoLink(link);
    if (mailto) {
      return mailto;
    }
  }
  return https ? { kind: "browser", url: https.href, host: https.hostname } : null;
}

/**
 * Сервер получателя пометил письмо как спам или поддельное.
 * Берём только первый `Authentication-Results`: его дописал принявший сервер,
 * ниже могут лежать строки самого отправителя.
 */
export function looksSuspicious(headers: Map<string, string[]>): boolean {
  let first = (name: string) => headers.get(name)?.[0] ?? "";
  let antispam = first("x-forefront-antispam-report");
  let level = Number(first("x-ms-exchange-organization-scl") || antispam.match(/\bSCL:(-?\d+)/i)?.[1]);
  return /\b(dmarc|compauth)=fail\b/i.test(first("authentication-results")) ||
    /^yes\b/i.test(first("x-spam-flag")) ||
    /^yes\b/i.test(first("x-spam-status")) ||
    /\b(SFV:(SPM|SKB)|CAT:(SPM|HSPM|PHSH|HPHSH|SPOOF|MALW))\b/i.test(antispam) ||
    level >= kSpamConfidenceLevel;
}
