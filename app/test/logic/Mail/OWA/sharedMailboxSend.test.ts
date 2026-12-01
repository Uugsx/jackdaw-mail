// @vitest-environment happy-dom

import { describe, expect, test, vi } from "vitest";
// app первым: иначе циклический импорт моделей ломает загрузку
import "../../../../logic/app";
import { appGlobal } from "../../../../logic/app";
import { PersonUID } from "../../../../logic/Abstract/PersonUID";
import { SpecialFolder } from "../../../../logic/Mail/Folder";
import { OWAAccount } from "../../../../logic/Mail/OWA/OWAAccount";
import { OWAFolder } from "../../../../logic/Mail/OWA/OWAFolder";
import { OWAError } from "../../../../logic/Mail/OWA/OWAError";
import { DummyMailStorage } from "../../../../logic/Mail/Store/DummyMailStorage";

function internalServerError(): OWAError {
  return new OWAError({
    json: { ResponseMessages: { Items: [{
      ResponseClass: "Error",
      ResponseCode: "ErrorInternalServerError",
      MessageText: "Внутренняя ошибка сервера. Не удается выполнить операцию.",
      MessageXml: { Value: [
        { Name: "InnerErrorResponseCode", Value: "ErrorQuotaExceeded" },
        { Name: "InnerErrorMessageText", Value: "Mailbox quota" },
      ] },
    }] } },
  });
}

function setup(options: { mainAccount?: boolean } = {}) {
  appGlobal.remoteApp = { OWA: {} };
  let main = new OWAAccount();
  main.storage = new DummyMailStorage();
  main.emailAddress = "nikita@example.test";
  let shared = new OWAAccount();
  shared.storage = new DummyMailStorage();
  shared.emailAddress = "integrators@example.test";
  shared.username = "integrators@example.test";
  if (options.mainAccount !== false) {
    shared.mainAccount = main;
  }
  let sharedSent = new OWAFolder(shared);
  sharedSent.id = "shared-sent";
  sharedSent.specialFolder = SpecialFolder.Sent;
  // Как у владельца: в «Отправленные» общего ящика копию класть нельзя
  sharedSent.mayCreateItems = async () => false;
  let mainSent = new OWAFolder(main);
  mainSent.id = "main-sent";
  mainSent.specialFolder = SpecialFolder.Sent;
  mainSent.getNewMessages = vi.fn(async () => mainSent.messages) as any;
  sharedSent.getNewMessages = vi.fn(async () => sharedSent.messages) as any;
  vi.spyOn(main, "getSpecialFolder").mockImplementation(type => type == SpecialFolder.Sent ? mainSent : null);
  vi.spyOn(shared, "getSpecialFolder").mockImplementation(type => type == SpecialFolder.Sent ? sharedSent : null);
  (shared as any).refreshAfterSend = vi.fn();
  (main as any).refreshAfterSend = vi.fn();

  let email = sharedSent.newEMail();
  email.subject = "Re: API для расчёта";
  email.from = new PersonUID("integrators@example.test", "integrators");
  email.to.add(new PersonUID("client@example.test", "Клиент"));
  email.html = "<p>ответ</p>";

  let savedIn: string[] = [];
  let callOWA = vi.fn();
  let account = options.mainAccount === false ? main : shared;
  account.callOWA = callOWA.mockImplementation(async (request: any) => {
    savedIn.push(request.Body.SavedItemFolderId.BaseFolderId.Id);
  });
  return { main, shared, email, mainSent, callOWA, savedIn };
}

describe("отправка из общего ящика: «Внутренняя ошибка сервера»", () => {
  test("письмо не ушло — один повтор с копией в «Отправленных» основного ящика", async () => {
    let { shared, email, callOWA, savedIn } = setup();
    callOWA.mockImplementationOnce(async (request: any) => {
      savedIn.push(request.Body.SavedItemFolderId.BaseFolderId.Id);
      throw internalServerError();
    });
    await shared.send(email);
    expect(callOWA).toHaveBeenCalledTimes(2);
    expect(savedIn).toEqual(["main-sent", "main-sent"]);
  });

  test("сервер ответил ошибкой, но письмо уже в «Отправленных» — без повторной отправки", async () => {
    let { shared, email, mainSent, callOWA } = setup();
    callOWA.mockImplementationOnce(async () => {
      let copy = mainSent.newEMail();
      copy.subject = email.subject;
      copy.sent = new Date();
      copy.to.add(new PersonUID("client@example.test"));
      mainSent.messages.add(copy);
      throw internalServerError();
    });
    await shared.send(email);
    expect(callOWA).toHaveBeenCalledOnce();
  });

  test("повтор тоже не прошёл — понятная ошибка с именем ящика", async () => {
    let { shared, email, callOWA } = setup();
    callOWA.mockImplementation(async () => {
      throw internalServerError();
    });
    await expect(shared.send(email)).rejects.toThrow(/integrators@example\.test.*InnerErrorMessageText=Mailbox quota/);
    expect(callOWA).toHaveBeenCalledTimes(2);
  });

  test("свой ящик: один повтор, затем ошибка сервера с подробностями", async () => {
    let { main, mainSent, callOWA } = setup({ mainAccount: false });
    let email = mainSent.newEMail();
    email.subject = "Тема";
    email.from = new PersonUID("nikita@example.test");
    email.to.add(new PersonUID("client@example.test"));
    email.html = "<p>текст</p>";
    callOWA.mockImplementation(async () => {
      throw internalServerError();
    });
    let error: any;
    try {
      await main.send(email);
    } catch (ex) {
      error = ex;
    }
    expect(error.message).toContain("Внутренняя ошибка сервера");
    expect(error.message).toContain("ErrorInternalServerError");
    expect(error.message).toContain("InnerErrorResponseCode=ErrorQuotaExceeded");
    expect(callOWA).toHaveBeenCalledTimes(2);
  });

  test("свой ящик: письмо уже ушло — без ошибки и без повтора", async () => {
    let { main, mainSent, callOWA } = setup({ mainAccount: false });
    let email = mainSent.newEMail();
    email.subject = "Re: обновить гиды";
    email.from = new PersonUID("nikita@example.test");
    email.to.add(new PersonUID("client@example.test"));
    email.html = "<p>текст</p>";
    callOWA.mockImplementationOnce(async () => {
      let copy = mainSent.newEMail();
      copy.subject = email.subject;
      copy.sent = new Date();
      copy.to.add(new PersonUID("client@example.test"));
      mainSent.messages.add(copy);
      throw internalServerError();
    });
    await main.send(email);
    expect(callOWA).toHaveBeenCalledOnce();
  });
});
