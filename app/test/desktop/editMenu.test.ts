import { expect, test } from "vitest";
import { editMenuItems, type EditMenuParams } from "../../../desktop/src/main/editMenu";

function params(isEditable: boolean, selectionText = ""): EditMenuParams {
  return {
    isEditable,
    selectionText,
    editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true } as EditMenuParams["editFlags"],
  };
}

test("в поле ввода меню есть и без ошибок орфографии", () => {
  let roles = editMenuItems(params(true), "ru-RU").map(item => item.role).filter(Boolean);
  expect(roles).toEqual(["cut", "copy", "paste", "pasteAndMatchStyle", "selectAll"]);
});

test("на выделенном тексте письма можно копировать", () => {
  expect(editMenuItems(params(false, "текст"), "en-US")).toMatchObject([{ role: "copy", label: "Copy" }]);
});

test("на пустом месте меню не показывается", () => {
  expect(editMenuItems(params(false), "ru")).toEqual([]);
});
