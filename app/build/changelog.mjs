#!/usr/bin/env node
/**
 * Список изменений для пользователей: app/logic/WhatsNew/changes.json.
 *
 * У новой записи нет номера версии (его назначает CI). Номер записи: первый тег v0.10.N,
 * в файле которого уже есть её id; если такого тега нет, это собираемая сейчас версия.
 *
 *   node app/build/changelog.mjs stamp <версия>                проставить номера в changes.json (CI перед сборкой)
 *   node app/build/changelog.mjs notes <версия>                текст выпуска GitHub
 *   node app/build/changelog.mjs site <версия канала> [html]   страница сайта
 *
 * Теги нужно получить заранее: git fetch --depth=1 origin '+refs/tags/v0.10.*:refs/tags/v0.10.*'
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assignVersions, compareVersions, groupByVersion } from "./changelog-core.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const kFile = "app/logic/WhatsNew/changes.json";
const kPage = "site/whats-new/index.html";
const kDefaultNotes = "Jackdaw Mail desktop.";

export function releaseNotes(entries, version) {
  let group = groupByVersion(entries.filter(entry => entry.version == version))[0];
  if (!group) {
    return kDefaultNotes;
  }
  let list = items => items.map(item => `- ${item}`).join("\n");
  return `### Что нового\n\n${list(group.ru)}\n\n### What's new\n\n${list(group.en)}`;
}

function escapeHTML(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatDate(date, locale) {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`))
    .replace(/\s*г\.$/, "");
}

/** Подставляет выпуски основного канала между метками страницы сайта */
export function renderPage(html, entries, latest) {
  let released = entries.filter(entry => entry.version && compareVersions(entry.version, latest) <= 0);
  let groups = groupByVersion(released);
  for (let [lang, locale] of [["ru", "ru-RU"], ["en", "en-GB"]]) {
    let sections = groups.map(group =>
      `        <h2 id="${lang}-${group.version}">${group.version}</h2>\n` +
      `        <p class="legal-meta">${formatDate(group.date, locale)}</p>\n` +
      `        <ul>\n${group[lang].map(item => `          <li>${escapeHTML(item)}</li>`).join("\n")}\n        </ul>`,
    ).join("\n");
    let marker = new RegExp(`(<!-- releases:${lang} -->)[\\s\\S]*?(<!-- /releases:${lang} -->)`);
    if (!marker.test(html)) {
      throw new Error(`На странице нет меток releases:${lang}`);
    }
    html = html.replace(marker, (_match, start, end) => `${start}\n${sections}\n        ${end}`);
  }
  return html;
}

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function taggedReleases(upTo) {
  return git("tag", "-l", "v0.10.*").split("\n")
    .map(tag => tag.trim())
    .filter(tag => /^v\d+\.\d+\.\d+$/.test(tag) && compareVersions(tag.slice(1), upTo) <= 0)
    .flatMap(tag => {
      try {
        let ids = JSON.parse(git("show", `${tag}:${kFile}`)).map(entry => entry.id);
        return [{ version: tag.slice(1), ids }];
      } catch {
        return []; // выпуск старше файла изменений
      }
    });
}

function main([command, version, page = kPage]) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.log(command == "notes" ? kDefaultNotes : `Версия «${version}» не выпускная, пропускаю`);
    return;
  }
  let file = resolve(root, kFile);
  let entries = JSON.parse(readFileSync(file, "utf8"));
  // Для сайта невыпущенные записи не показываются
  let versioned = assignVersions(entries, taggedReleases(version), command == "site" ? null : version);
  if (command == "stamp") {
    writeFileSync(file, JSON.stringify(versioned, null, 2) + "\n");
  } else if (command == "notes") {
    console.log(releaseNotes(versioned, version));
  } else if (command == "site") {
    let path = resolve(root, page);
    writeFileSync(path, renderPage(readFileSync(path, "utf8"), versioned, version));
  } else {
    throw new Error(`Неизвестная команда: ${command}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) == fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
