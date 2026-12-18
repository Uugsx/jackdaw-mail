import type { ContextMenuParams, MenuItemConstructorOptions } from "electron";

/** Что из стандартных действий сейчас возможно */
export type EditMenuParams = Pick<ContextMenuParams, "isEditable" | "selectionText" | "editFlags">;

const kLabels = {
  ru: { cut: "Вырезать", copy: "Копировать", paste: "Вставить", pastePlain: "Вставить без форматирования", selectAll: "Выделить всё" },
  en: { cut: "Cut", copy: "Copy", paste: "Paste", pastePlain: "Paste without formatting", selectAll: "Select all" },
};

/** Стандартные пункты меню по правой кнопке. Пустой список: меню показывать незачем. */
export function editMenuItems(params: EditMenuParams, locale: string): MenuItemConstructorOptions[] {
  let labels = locale.startsWith("ru") ? kLabels.ru : kLabels.en;
  let flags = params.editFlags;
  if (params.isEditable) {
    return [
      { role: "cut", label: labels.cut, enabled: flags.canCut },
      { role: "copy", label: labels.copy, enabled: flags.canCopy },
      { role: "paste", label: labels.paste, enabled: flags.canPaste },
      { role: "pasteAndMatchStyle", label: labels.pastePlain, enabled: flags.canPaste },
      { type: "separator" },
      { role: "selectAll", label: labels.selectAll, enabled: flags.canSelectAll },
    ];
  }
  if (params.selectionText?.trim()) {
    return [{ role: "copy", label: labels.copy, enabled: flags.canCopy }];
  }
  return [];
}
