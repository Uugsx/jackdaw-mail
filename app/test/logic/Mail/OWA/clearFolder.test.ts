import "../../../../logic/app";
import { appGlobal } from "../../../../logic/app";
import { OWAAccount } from "../../../../logic/Mail/OWA/OWAAccount";
import { OWAError } from "../../../../logic/Mail/OWA/OWAError";
import { DummyMailStorage } from "../../../../logic/Mail/Store/DummyMailStorage";
import { SpecialFolder } from "../../../../logic/Mail/Folder";
import { expect, test } from "vitest";

function newFolderWithTrash(count: number) {
  appGlobal.remoteApp = { OWA: {} };
  let account = new OWAAccount();
  account.storage = new DummyMailStorage();
  let trash = account.newFolder();
  trash.id = "trash";
  trash.specialFolder = SpecialFolder.Trash;
  let folder = account.newFolder();
  folder.id = "big";
  folder.specialFolder = SpecialFolder.Normal;
  account.rootFolders.add(trash);
  account.rootFolders.add(folder);
  for (let f of [trash, folder]) {
    f.releaseDeletionAfterGracePeriod = () => {};
    (f as any).haveReadFolder = true;
  }
  for (let index = 0; index < count; index++) {
    let message = folder.newEMail();
    message.itemID = `m${index}`;
    message.isRead = index % 2 == 0;
    folder.messages.add(message);
  }
  folder.countTotal = count;
  folder.countUnread = Math.floor(count / 2);
  folder.dirty = false;
  return { account, folder, trash };
}

test("очистка большой папки: один EmptyFolder в «Удалённые», без списка и MoveItem", async () => {
  let { account, folder, trash } = newFolderWithTrash(2142);
  let requests: any[] = [];
  (account as any).callOWA = async (request: any) => {
    requests.push(request);
    return { ResponseClass: "Success", ResponseCode: "NoError" };
  };

  await folder.clearFolder();

  expect(requests.map(request => request.action)).toEqual(["EmptyFolder"]);
  expect(requests[0].Body.DeleteType).toBe("MoveToDeletedItems");
  expect(requests[0].Body.DeleteSubFolders).toBe(false);
  expect(requests[0].Body.FolderIds[0].Id).toBe("big");
  expect(folder.messages.isEmpty).toBe(true);
  expect(folder.countTotal).toBe(0);
  expect(folder.countUnread).toBe(0);
  expect(folder.clearProgress).toBeNull();
  expect(trash.countTotal).toBe(2142);
});

test("папка пустеет сразу, ещё до ответа сервера, и показывает ход", async () => {
  let { account, folder } = newFolderWithTrash(10);
  let release!: () => void;
  (account as any).callOWA = () => new Promise(resolve => {
    release = () => resolve({ ResponseClass: "Success", ResponseCode: "NoError" });
  });

  let clearing = folder.clearFolder();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(folder.messages.isEmpty).toBe(true);
  expect(folder.countTotal).toBe(0);
  expect(folder.clearProgress).toEqual({ phase: "deleting", completed: 0, total: 10 });
  release();
  await clearing;
  expect(folder.clearProgress).toBeNull();
});

test("сервер не выполнил EmptyFolder: перенос пачками по 200 с ходом", async () => {
  let { account, folder } = newFolderWithTrash(450);
  let moveSizes: number[] = [];
  let progress: number[] = [];
  folder.subscribe(() => {
    if (folder.clearProgress?.phase == "deleting") {
      progress.push(folder.clearProgress.completed);
    }
  });
  (account as any).callOWA = async (request: any) => {
    if (request.action == "EmptyFolder") {
      throw new OWAError({ json: { ResponseClass: "Error", ResponseCode: "ErrorCannotEmptyFolder", MessageText: "Cannot empty" } });
    }
    if (request.action == "MoveItem") {
      moveSizes.push(request.Body.ItemIds.length);
      return { ResponseMessages: { Items: request.Body.ItemIds.map(() => ({ ResponseClass: "Success", ResponseCode: "NoError" })) } };
    }
    throw new Error(`Неожиданный запрос OWA: ${request.action}`);
  };

  await folder.clearFolder();

  expect(moveSizes).toEqual([200, 200, 50]);
  expect(progress).toContain(200);
  expect(progress).toContain(400);
  expect(folder.messages.isEmpty).toBe(true);
  expect(folder.countTotal).toBe(0);
  expect(folder.clearProgress).toBeNull();
});

test("сетевая ошибка EmptyFolder: письма и счётчики возвращаются, ошибка видна", async () => {
  let { account, folder } = newFolderWithTrash(3);
  let messages = [...folder.messages.contents];
  (account as any).callOWA = async () => {
    throw new Error("Network down");
  };

  await expect(folder.clearFolder()).rejects.toThrow("Network down");

  expect(folder.messages.contents).toEqual(messages);
  expect(folder.countTotal).toBe(3);
  expect(folder.countUnread).toBe(1);
  expect(folder.clearProgress).toBeNull();
});
