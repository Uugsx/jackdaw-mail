import { expect, test } from "vitest";
import { appGlobal } from "../../../../logic/app.ts"; // defeats circular import
import { EWSAccount } from "../../../../logic/Mail/EWS/EWSAccount";
import { EWSItemError } from "../../../../logic/Mail/EWS/EWSError";
import { SpecialFolder } from "../../../../logic/Mail/Folder";
import { DummyMailStorage } from "../../../../logic/Mail/Store/DummyMailStorage";

function newFolderWithTrash(count: number) {
  void appGlobal;
  let account = new EWSAccount();
  account.storage = new DummyMailStorage();
  let trash = account.newFolder();
  trash.specialFolder = SpecialFolder.Trash;
  let folder = account.newFolder();
  folder.id = "big";
  folder.specialFolder = SpecialFolder.Normal;
  account.rootFolders.add(trash);
  account.rootFolders.add(folder);
  for (let index = 0; index < count; index++) {
    let message = folder.newEMail();
    message.itemID = `item-${index}`;
    folder.messages.add(message);
  }
  folder.countTotal = count;
  return { account, folder, trash };
}

test("EWS: очистка папки — один EmptyFolder с переносом в «Удалённые»", async () => {
  let { account, folder, trash } = newFolderWithTrash(2142);
  let requests: any[] = [];
  (account as any).callEWS = async (request: any) => {
    requests.push(request);
    return { ResponseClass: "Success" };
  };

  await folder.clearFolder();

  expect(requests.length).toBe(1);
  expect(requests[0].m$EmptyFolder.DeleteType).toBe("MoveToDeletedItems");
  expect(requests[0].m$EmptyFolder.DeleteSubFolders).toBe(false);
  expect(folder.messages.isEmpty).toBe(true);
  expect(folder.countTotal).toBe(0);
  expect(folder.clearProgress).toBeNull();
  expect(trash.countTotal).toBe(2142);
});

test("EWS: сервер отказал в EmptyFolder — письма переносятся прежним путём", async () => {
  let { account, folder } = newFolderWithTrash(3);
  let actions: string[] = [];
  (account as any).callEWS = async (request: any) => {
    if (request.m$EmptyFolder) {
      actions.push("EmptyFolder");
      throw new EWSItemError({ ResponseClass: "Error", ResponseCode: "ErrorCannotEmptyFolder", MessageText: "Cannot empty" }, request);
    }
    actions.push("MoveItem");
    return request.m$MoveItem.m$ItemIds.t$ItemId.map(() => ({ ResponseClass: "Success" }));
  };

  await folder.clearFolder();

  expect(actions).toEqual(["EmptyFolder", "MoveItem"]);
  expect(folder.messages.isEmpty).toBe(true);
  expect(folder.countTotal).toBe(0);
});
