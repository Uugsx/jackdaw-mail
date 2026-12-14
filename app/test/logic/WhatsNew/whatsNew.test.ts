import { describe, expect, test } from "vitest";
import changes from "../../../logic/WhatsNew/changes.json";
import { releasesToShow, updateHistory } from "../../../logic/WhatsNew/whatsNew";
import { assignVersions } from "../../../build/changelog-core.mjs";
import { releaseNotes, renderPage } from "../../../build/changelog.mjs";

const entry = (id: string, version?: string) =>
  ({ id, ...(version ? { version } : {}), date: "2026-12-01", ru: [`ru ${id}`], en: [`en ${id}`] });
const entries = [entry("v5", "0.10.5"), entry("v4", "0.10.4"), entry("v3", "0.10.3")];
const versions = list => list.map(release => release.version);

describe("окно «Что нового»", () => {
  test("после обновления: все версии с прошлой установленной", () => {
    expect(versions(releasesToShow("0.10.3", "0.10.5", true, entries))).toEqual(["0.10.5", "0.10.4"]);
  });

  test("повторный запуск и откат ничего не показывают", () => {
    expect(releasesToShow("0.10.5", "0.10.5", true, entries)).toEqual([]);
    expect(releasesToShow("0.10.5", "0.10.4", true, entries)).toEqual([]);
  });

  test("чистая установка не показывает, первое обновление показывает только текущую версию", () => {
    expect(releasesToShow(null, "0.10.5", false, entries)).toEqual([]);
    expect(versions(releasesToShow(null, "0.10.5", true, entries))).toEqual(["0.10.5"]);
  });

  test("локальная сборка не показывает", () => {
    expect(releasesToShow("0.10.3", "0.10.0-dev", true, entries)).toEqual([]);
  });

  test("записи одной версии объединяются, без номера стоят первыми", () => {
    let history = updateHistory([entry("new"), entry("a", "0.10.5"), entry("b", "0.10.5")]);
    expect(versions(history)).toEqual([undefined, "0.10.5"]);
    expect(history[1].ru).toEqual(["ru a", "ru b"]);
  });
});

describe("номера версий и тексты для CI", () => {
  const tagged = [{ version: "0.10.7", ids: ["old", "mid"] }, { version: "0.10.6", ids: ["old"] }];

  test("номер: первый тег с этой записью, иначе собираемая версия", () => {
    let result = assignVersions([entry("new"), entry("mid"), entry("old")], tagged, "0.10.8");
    expect(versions(result)).toEqual(["0.10.8", "0.10.7", "0.10.6"]);
  });

  test("на сайте нет невыпущенных записей", () => {
    let html = "<!-- releases:ru --><!-- /releases:ru --><!-- releases:en --><!-- /releases:en -->";
    let page = renderPage(html, [entry("new"), entry("next", "0.10.9"), entry("a<b", "0.10.5")], "0.10.5");
    expect(page).toContain("en a&lt;b");
    expect(page).not.toContain("en new");
    expect(page).not.toContain("0.10.9");
    expect(renderPage(page, [entry("a<b", "0.10.5")], "0.10.5")).toBe(page);
  });

  test("выпуск без записей получает обычный текст", () => {
    expect(releaseNotes(entries, "0.10.99")).toBe("Jackdaw Mail desktop.");
    expect(releaseNotes(entries, "0.10.5")).toContain("- ru v5");
  });

  test("файл изменений заполнен", () => {
    expect(new Set(changes.map(change => change.id)).size).toBe(changes.length);
    for (let change of changes) {
      expect(change.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(change.ru.length).toBeGreaterThan(0);
      expect(change.en.length).toBe(change.ru.length);
      expect(JSON.stringify(change)).not.toContain("\u2014");
    }
  });
});
