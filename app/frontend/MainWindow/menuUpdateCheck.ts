import { appGlobal } from "../../logic/app";
import { gt } from "../../l10n/l10n";
import { friendlyErrorMessage } from "../../logic/util/friendlyError";
import { openAboutForUpdate } from "../Settings/About/updateNavigation";
import {
  messageForUpdateError,
  messageForUpdateErrorCode,
  type UpdateErrorCode,
} from "../Settings/About/updateMessages";

/** Срок ожидания связи с backend после открытия главного окна из меню. */
const kRemoteAppWaitMs = 15_000;

export type MenuUpdateStatus = {
  phase?: string;
  readyToInstall?: boolean;
  error?: string | null;
  errorCode?: string | null;
  appVersion?: string;
};

export type MenuUpdaterRemoteApp = {
  checkForUpdate(force: boolean): Promise<boolean>;
  getUpdateStatus(): Promise<MenuUpdateStatus>;
  platform?(): Promise<string>;
};

export type MenuUpdateCheckUI = {
  showMessage(message: string): void;
  openUpdatePage(): void;
};

const kUpdateInProgressPhases = new Set(["available", "downloading", "downloaded"]);

function hasUpdate(status: MenuUpdateStatus): boolean {
  return !!status.readyToInstall || kUpdateInProgressPhases.has(status.phase ?? "");
}

function isUpdaterRemoteApp(value: unknown): value is MenuUpdaterRemoteApp {
  const remote = value as Partial<MenuUpdaterRemoteApp> | null | undefined;
  return typeof remote?.checkForUpdate === "function" &&
    typeof remote?.getUpdateStatus === "function";
}

/** Та же проверка, что кнопка «Проверить обновление» в Настройки → О программе.
 * Нет обновления — системное сообщение с версией; есть — раздел «О программе»
 * с загрузкой и установкой; ошибка — понятным текстом. */
export async function runMenuUpdateCheck(
  remoteApp: MenuUpdaterRemoteApp | undefined,
  ui: MenuUpdateCheckUI,
): Promise<void> {
  if (!remoteApp) {
    ui.showMessage(gt`Could not check for updates.` + "\n" + gt`Automatic updates are not configured in this build.`);
    return;
  }
  // Обновление уже найдено или скачивается: повторная проверка начала бы загрузку заново
  if (hasUpdate(await remoteApp.getUpdateStatus())) {
    ui.openUpdatePage();
    return;
  }
  let checkError: unknown;
  try {
    await remoteApp.checkForUpdate(true);
  } catch (ex) {
    checkError = ex;
  }
  const status = await remoteApp.getUpdateStatus();
  if (hasUpdate(status)) {
    ui.openUpdatePage();
    return;
  }
  if (status.phase === "uptodate" && !checkError) {
    const version = status.appVersion ?? "";
    ui.showMessage(gt`You have the latest version: ${version}`);
    return;
  }
  let isMac = false;
  try {
    isMac = await remoteApp.platform?.() === "darwin";
  } catch {
    isMac = false;
  }
  const installer = isMac ? ".dmg" : "setup.exe";
  const detail = status.errorCode
    ? messageForUpdateErrorCode(status.errorCode as UpdateErrorCode, installer)
    : messageForUpdateError(status.error, installer) ??
      (status.error ? friendlyErrorMessage(new Error(status.error)) : undefined) ??
      (checkError ? friendlyErrorMessage(checkError) : undefined) ??
      gt`Automatic updates are not configured in this build.`;
  ui.showMessage(gt`Could not check for updates.` + "\n" + detail);
}

/** Связь с backend появляется не сразу после открытия окна: ждём её. */
async function waitForUpdaterRemoteApp(timeoutMs = kRemoteAppWaitMs): Promise<MenuUpdaterRemoteApp | undefined> {
  if (isUpdaterRemoteApp(appGlobal.remoteApp)) {
    return appGlobal.remoteApp;
  }
  return await new Promise(resolve => {
    let unsubscribe: (() => void) | undefined;
    const timer = setTimeout(() => {
      unsubscribe?.();
      resolve(undefined);
    }, timeoutMs);
    unsubscribe = appGlobal.subscribe(() => {
      if (!isUpdaterRemoteApp(appGlobal.remoteApp)) {
        return;
      }
      clearTimeout(timer);
      queueMicrotask(() => unsubscribe?.());
      resolve(appGlobal.remoteApp);
    });
  });
}

/** Пункт «Проверить обновления…» нативного меню. */
export async function checkForUpdatesFromMenu(): Promise<void> {
  await runMenuUpdateCheck(await waitForUpdaterRemoteApp(), {
    showMessage: message => alert(message),
    openUpdatePage: openAboutForUpdate,
  });
}
