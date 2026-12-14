import { describe, expect, test } from "vitest";
import { chooseUnsubscribeMethod, looksSuspicious, readHeaders } from "../../../../logic/Mail/Unsubscribe/headers";

function headers(...lines: string[]) {
  return readHeaders(new TextEncoder().encode(lines.join("\r\n") + "\r\n\r\nList-Unsubscribe: <https://body.example/>\r\n"));
}

describe("разбор заголовков", () => {
  test("перенесённая строка склеивается, тело письма не читается", () => {
    let parsed = headers("From: a@example.com", "List-Unsubscribe: <mailto:u@example.com>,", " <https://example.com/u?", "\tid=1>");
    expect(chooseUnsubscribeMethod(parsed)).toEqual({ kind: "mailto", address: "u@example.com", subject: "", body: "" });
    expect(chooseUnsubscribeMethod(headers("From: a@example.com"))).toBeNull();
  });
});

describe("выбор способа", () => {
  const list = "List-Unsubscribe: <mailto:u@example.com?subject=stop%20me&body=a+b>, <https://example.com/u?id=1>";
  const oneClick = "List-Unsubscribe-Post: List-Unsubscribe=One-Click";

  test("один клик важнее письма", () => {
    expect(chooseUnsubscribeMethod(headers(list, oneClick)))
      .toEqual({ kind: "oneClick", url: "https://example.com/u?id=1", host: "example.com" });
  });
  test("без одного клика отправляется письмо, `+` остаётся плюсом", () => {
    expect(chooseUnsubscribeMethod(headers(list)))
      .toEqual({ kind: "mailto", address: "u@example.com", subject: "stop me", body: "a+b" });
  });
  test("только https открывается в браузере", () => {
    expect(chooseUnsubscribeMethod(headers("List-Unsubscribe: <https://example.com/u>")))
      .toEqual({ kind: "browser", url: "https://example.com/u", host: "example.com" });
  });
  test("http, чужие схемы, несколько адресатов и логин в адресе не годятся", () => {
    for (let link of ["http://example.com/u", "file:///etc/passwd", "javascript:alert(1)",
        "mailto:a@example.com,b@example.com", "mailto:%ZZ@example.com", "https://user:pw@example.com/u"]) {
      expect(chooseUnsubscribeMethod(headers(`List-Unsubscribe: <${link}>`, oneClick))).toBeNull();
    }
  });
  test("перевод строки в теме не добавляет заголовков", () => {
    let method = chooseUnsubscribeMethod(headers("List-Unsubscribe: <mailto:u@example.com?subject=a%0D%0ABcc:x@y.z&bcc=x@y.z>"));
    expect(method).toEqual({ kind: "mailto", address: "u@example.com", subject: "a Bcc:x@y.z", body: "" });
  });
});

describe("подозрительные письма", () => {
  test("отметки принявшего сервера", () => {
    expect(looksSuspicious(headers("Authentication-Results: mx.example; spf=pass; dmarc=fail action=none"))).toBe(true);
    expect(looksSuspicious(headers("X-Spam-Flag: YES"))).toBe(true);
    expect(looksSuspicious(headers("X-Forefront-Antispam-Report: CIP:1.2.3.4;SCL:6;SFV:SPM;"))).toBe(true);
    expect(looksSuspicious(headers("X-MS-Exchange-Organization-SCL: 5"))).toBe(true);
  });
  test("обычная рассылка и подделанная вторая строка", () => {
    expect(looksSuspicious(headers("Authentication-Results: mx.example; dkim=pass; dmarc=pass",
      "Authentication-Results: sender; dmarc=fail", "X-Forefront-Antispam-Report: SCL:1;SFV:NSPM;"))).toBe(false);
  });
});
