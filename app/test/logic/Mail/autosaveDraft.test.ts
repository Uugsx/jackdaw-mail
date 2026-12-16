// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from "vitest";
// app первым: иначе циклический импорт моделей ломает загрузку ComposeActions
import "../../../logic/app";
import { ComposeActions } from "../../../logic/Mail/ComposeActions";
import { EMail } from "../../../logic/Mail/EMail";
import { Folder, SpecialFolder } from "../../../logic/Mail/Folder";
import { DeleteStrategy, MailAccount } from "../../../logic/Mail/MailAccount";

describe("автосохранение черновика", () => {
  let drafts: Folder;
  let mail: EMail;
  let deleted: { pID: string | number, strategy?: DeleteStrategy }[];

  function copy(pID: number, messageID = mail.messageID): EMail {
    let message = new EMail(drafts);
    message.pID = pID;
    message.messageID = messageID;
    message.deleteMessage = async strategy => {
      deleted.push({ pID, strategy });
      drafts.messages.remove(message);
    };
    return message;
  }

  beforeEach(() => {
    deleted = [];
    let account = new MailAccount();
    drafts = new Folder(account);
    drafts.specialFolder = SpecialFolder.Drafts;
    account.rootFolders.add(drafts);
    drafts.listMessages = vi.fn(async () => drafts.messages) as any;
    mail = new EMail(drafts);
    mail.messageID = "letter@example.test";
    vi.spyOn(mail, "regenerateTextFromHTML").mockImplementation(() => undefined);
  });

  test("прежняя копия удаляется мимо корзины, когда новая появилась", async () => {
    drafts.messages.add(copy(1));
    drafts.addMessage = async () => { drafts.messages.add(copy(2)); };
    await new ComposeActions(mail).autosaveDraft();
    expect(deleted).toEqual([{ pID: 1, strategy: DeleteStrategy.DeleteImmediately }]);
    expect(drafts.messages.contents.map(m => m.pID)).toEqual([2]);
  });

  test("новая копия на сервере не видна: ничего не удаляем", async () => {
    drafts.messages.add(copy(1));
    drafts.addMessage = async () => undefined;
    await new ComposeActions(mail).autosaveDraft();
    expect(deleted).toEqual([]);
  });

  test("сервер обновил черновик на месте: ничего не удаляем", async () => {
    drafts.messages.add(copy(1));
    drafts.addMessage = vi.fn(async () => undefined);
    await new ComposeActions(mail).autosaveDraft();
    expect(drafts.messages.length).toBe(1);
  });

  test("ошибка сохранения: прежняя копия остаётся", async () => {
    drafts.messages.add(copy(1));
    drafts.addMessage = async () => { throw new Error("offline"); };
    await expect(new ComposeActions(mail).autosaveDraft()).rejects.toThrow("offline");
    expect(deleted).toEqual([]);
  });

  test("чужие черновики не трогаем", async () => {
    drafts.messages.add(copy(1, "other@example.test"));
    drafts.addMessage = async () => { drafts.messages.add(copy(2)); };
    await new ComposeActions(mail).autosaveDraft();
    expect(deleted).toEqual([]);
  });
});
