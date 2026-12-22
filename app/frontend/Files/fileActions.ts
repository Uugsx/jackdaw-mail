import { get } from "svelte/store";
import { Directory } from "../../logic/Files/Directory";
import { File } from "../../logic/Files/File";
import type { FileOrDirectory } from "../../logic/Files/FileOrDirectory";
import { appGlobal } from "../../logic/app";
import { confirmDeleteFileOrFolder } from "./confirmDelete";
import { selectedFile, selectedFolder } from "./selected";

/** Действия с файлом: общие для панели действий и клавиш раздела «Файлы» */

export async function deleteFileWithConfirm(file: FileOrDirectory): Promise<void> {
  if (!confirmDeleteFileOrFolder(file)) {
    return;
  }
  await file.deleteIt();
  if (get(selectedFile) == file) {
    selectedFile.set(null);
  }
  if (get(selectedFolder) == file && file instanceof Directory) {
    selectedFolder.set(file.parent);
  }
}

/**
 * Cmd/Ctrl+C: файл в буфер (вставляется в Finder, Проводник, письмо), в текст вставится имя.
 * Папку и файл, который не скачать, копируем только именем.
 */
export async function copyFileToClipboard(file: FileOrDirectory): Promise<void> {
  let remoteApp = appGlobal.remoteApp;
  if (file instanceof File && remoteApp?.writeContentsAndTextToClipboard) {
    if (!file.contents) {
      await file.download();
    }
    if (file.contents) {
      await remoteApp.writeContentsAndTextToClipboard(file.name, new Uint8Array(await file.contents.arrayBuffer()), file.name);
      return;
    }
  }
  await (remoteApp?.writeTextToClipboard ? remoteApp.writeTextToClipboard(file.name) : navigator.clipboard.writeText(file.name));
}
