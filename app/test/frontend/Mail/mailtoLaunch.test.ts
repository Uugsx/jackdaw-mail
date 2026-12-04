// app first, to resolve the import cycle around Abstract/Account.ts
import { appGlobal } from "../../../logic/app";
import { IMAPAccount } from "../../../logic/Mail/IMAP/IMAPAccount";
import { MailIdentity } from "../../../logic/Mail/MailIdentity";
import { SpecialFolder } from "../../../logic/Mail/Folder";
import type { PersonUID } from "../../../logic/Abstract/PersonUID";
import { LaunchArgGuard, waitForSentFolder } from "../../../frontend/Mail/mailtoLaunch";
import { beforeAll, describe, expect, test } from "vitest";

let account: IMAPAccount;

beforeAll(() => {
  let storage = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  } as any;
  appGlobal.remoteApp = {
    createIMAPFlowConnection: () => {
      throw new Error("The test should not talk to a server");
    },
  } as any;
  account = new IMAPAccount();
  account.emailAddress = "me@example.com";
  account.realname = "Me";
  let identity = new MailIdentity(account);
  identity.emailAddress = "me@example.com";
  identity.realname = "Me";
  account.identities.add(identity);
});

function addFolder(target: IMAPAccount, special: SpecialFolder) {
  let folder = target.newFolder();
  folder.name = special;
  folder.specialFolder = special;
  target.rootFolders.add(folder);
}

const addresses = (persons: { contents: PersonUID[] }) =>
  persons.contents.map(person => person.emailAddress.toLowerCase());

describe("Запуск ссылкой mailto: до загрузки папок", () => {
  test("ждёт появления «Отправленных», затем письмо создаётся", async () => {
    let fresh = new IMAPAccount();
    fresh.emailAddress = "late@example.com";
    expect(fresh.findSpecialFolder(SpecialFolder.Sent)).toBeFalsy();
    let waiting = waitForSentFolder(fresh, 5, 0.01);
    setTimeout(() => {
      addFolder(fresh, SpecialFolder.Inbox);
      addFolder(fresh, SpecialFolder.Sent);
    }, 50);
    await expect(waiting).resolves.toBe(true);
    let mail = fresh.newEMailFrom();
    mail.compose.populateFromMailtoURL("mailto:a@example.com");
    expect(addresses(mail.to)).toEqual(["a@example.com"]);
  });

  test("папки уже есть — не ждёт", async () => {
    addFolder(account, SpecialFolder.Sent);
    let start = Date.now();
    await expect(waitForSentFolder(account, 5, 1)).resolves.toBe(true);
    expect(Date.now() - start).toBeLessThan(500);
  });

  test("папка так и не появилась — сдаётся по сроку, не зависает", async () => {
    let empty = new IMAPAccount();
    await expect(waitForSentFolder(empty, 0.05, 0.01)).resolves.toBe(false);
  });
});

describe("Одна ссылка — одно окно письма", () => {
  test("повтор устаревшего значения не обрабатывается, после сброса — снова", () => {
    let guard = new LaunchArgGuard();
    expect(guard.take("mailto:a@example.com")).toBe(true);
    // Реактивный блок перезапустился до уведомления о сбросе
    expect(guard.take("mailto:a@example.com")).toBe(false);
    // Новая ссылка — сразу
    expect(guard.take("mailto:b@example.com")).toBe(true);
    // Backend сбросил значение, пользователь снова нажал ту же ссылку
    guard.reset();
    expect(guard.take("mailto:b@example.com")).toBe(true);
  });
});

describe("Разбор mailto:", () => {
  test("несколько адресов, тема и текст в кодировке, cc и bcc", () => {
    let mail = account.newEMailFrom();
    mail.compose.populateFromMailtoURL(
      "mailto:a@example.com,b@example.com?subject=%D0%A2%D0%B5%D1%81%D1%82%20%26%20%D0%BE%D1%82%D1%87%D1%91%D1%82"
      + "&cc=c@example.com&bcc=d%40example.com&body=%D0%A1%D1%82%D1%80%D0%BE%D0%BA%D0%B0%201%0D%0A%D0%A1%D1%82%D1%80%D0%BE%D0%BA%D0%B0%202");
    expect(addresses(mail.to)).toEqual(["a@example.com", "b@example.com"]);
    expect(addresses(mail.cc)).toEqual(["c@example.com"]);
    expect(addresses(mail.bcc)).toEqual(["d@example.com"]);
    expect(mail.subject).toBe("Тест & отчёт");
    // Редактор показывает HTML — текст должен попасть именно туда
    expect(mail.rawHTMLDangerous).toContain("Строка 1");
    expect(mail.rawHTMLDangerous).toContain("Строка 2");
    expect(mail.text).toContain("Строка 1");
  });

  test("без body письмо не трогается: подпись остаётся", () => {
    let mail = account.newEMailFrom();
    mail.rawHTMLDangerous = `<p></p><footer class="signature">Подпись</footer>`;
    mail.compose.populateFromMailtoURL("mailto:x@example.com?subject=Hi");
    expect(mail.rawHTMLDangerous).toContain("Подпись");
  });

  test("HTML в body не исполняется, а показывается текстом", () => {
    let mail = account.newEMailFrom();
    mail.compose.populateFromMailtoURL("mailto:x@example.com?body=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E");
    expect(mail.rawHTMLDangerous).not.toMatch(/<img/i);
  });

  test("отправитель — учётка, из которой создаётся письмо", () => {
    let mail = account.newEMailFrom();
    mail.compose.populateFromMailtoURL("mailto:x@example.com");
    expect(mail.from.emailAddress).toBe("me@example.com");
  });
});
