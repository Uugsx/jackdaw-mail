import { describe, expect, it, vi } from "vitest";

vi.mock("../../../logic/app", () => ({ appGlobal: { remoteApp: undefined, subscribe: () => () => {} } }));
vi.mock("../../../frontend/Settings/About/updateNavigation", () => ({ openAboutForUpdate: vi.fn() }));

import {
  runMenuUpdateCheck,
  type MenuUpdateStatus,
  type MenuUpdaterRemoteApp,
} from "../../../frontend/MainWindow/menuUpdateCheck";

function setup(before: MenuUpdateStatus, after: MenuUpdateStatus, checkError?: Error) {
  const remote: MenuUpdaterRemoteApp = {
    checkForUpdate: vi.fn(async () => {
      if (checkError) {
        throw checkError;
      }
      return false;
    }),
    getUpdateStatus: vi.fn()
      .mockResolvedValueOnce(before)
      .mockResolvedValue(after),
    platform: async () => "darwin",
  };
  const ui = { showMessage: vi.fn(), openUpdatePage: vi.fn() };
  return { remote, ui };
}

describe("Проверить обновления… из меню приложения", () => {
  it("обновления нет — сообщение с текущей версией", async () => {
    const { remote, ui } = setup({ phase: "idle" }, { phase: "uptodate", appVersion: "0.10.386" });
    await runMenuUpdateCheck(remote, ui);
    expect(remote.checkForUpdate).toHaveBeenCalledWith(true);
    expect(ui.showMessage).toHaveBeenCalledWith("You have the latest version: 0.10.386");
    expect(ui.openUpdatePage).not.toHaveBeenCalled();
  });

  it("обновление найдено — открывается раздел обновления", async () => {
    const { remote, ui } = setup({ phase: "idle" }, { phase: "downloading" });
    await runMenuUpdateCheck(remote, ui);
    expect(ui.openUpdatePage).toHaveBeenCalledOnce();
    expect(ui.showMessage).not.toHaveBeenCalled();
  });

  it("загрузка уже идёт — без повторной проверки", async () => {
    const { remote, ui } = setup({ phase: "downloaded", readyToInstall: true }, { phase: "downloaded" });
    await runMenuUpdateCheck(remote, ui);
    expect(remote.checkForUpdate).not.toHaveBeenCalled();
    expect(ui.openUpdatePage).toHaveBeenCalledOnce();
  });

  it("сборка без OTA — понятный текст ошибки", async () => {
    const { remote, ui } = setup({ phase: "idle" }, { phase: "unsupported", errorCode: "ota-not-configured" });
    await runMenuUpdateCheck(remote, ui);
    const message = ui.showMessage.mock.calls[0][0] as string;
    expect(message).toContain("Could not check for updates.");
    expect(message).toContain(".dmg");
  });

  it("сетевая ошибка — сообщение об ошибке, не «последняя версия»", async () => {
    const { remote, ui } = setup({ phase: "idle" }, { phase: "idle", error: "Update check timed out" }, new Error("Update check timed out"));
    await runMenuUpdateCheck(remote, ui);
    const message = ui.showMessage.mock.calls[0][0] as string;
    expect(message).toContain("Could not check for updates.");
    expect(message).not.toContain("latest version");
  });

  it("нет связи с backend — сообщение, без падения", async () => {
    const ui = { showMessage: vi.fn(), openUpdatePage: vi.fn() };
    await runMenuUpdateCheck(undefined, ui);
    expect(ui.showMessage).toHaveBeenCalledOnce();
  });
});
