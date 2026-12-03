#!/usr/bin/env node
/**
 * Набор «рисованных» значков оформления «Карандаш». Генерирует app/frontend/pencil-icons.css:
 * для каждого значка lucide (класс `lucide-<имя>` у <svg>) пересборка через CSS mask — родные пути
 * скрываются, форма берётся из свёрстанного здесь штриха с лёгкой неровностью линий.
 *   node desktop/scripts/gen-pencil-icons.mjs
 * Правила действуют только под :root[data-style="pencil"], «Обычный» вид и «Журнал» не затронуты.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ledgerGlyphs } from "./ledger-glyphs.mjs";
import { pencilGlyphs } from "./pencil-glyphs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
/* Тема: pencil (по умолчанию) — мягкий округлый штрих; ledger — строгий «чертёжный»: тоньше,
 * торцы квадратные, углы острые. Геометрия общая, различие — в штрихе. */
const theme = process.argv[2] === "ledger" ? "ledger" : "pencil";
const style = {
  pencil: { stroke: 1.7, cap: "round", join: "round", fillW: 1.2 },
  ledger: { stroke: 1.6, cap: "square", join: "miter", fillW: 0.6 },
}[theme];
const out = path.resolve(here, `../../app/frontend/${theme}-icons.css`);

const kRing = "M12 4.2 C16.4 4 20 7.5 19.8 12 C19.6 16.5 16.2 19.9 11.8 19.8 C7.5 19.7 4.1 16.3 4.2 11.9 C4.3 7.8 7.7 4.4 12 4.2 Z";
const kFolder = "M3.8 6.4 C3.8 5.7 4.3 5.2 5 5.2 H9.4 C9.8 5.2 10.1 5.4 10.4 5.7 L11.6 7 H19 C19.7 7 20.2 7.5 20.2 8.2 V17.6 C20.2 18.3 19.7 18.8 19 18.8 H5 C4.3 18.8 3.8 18.3 3.8 17.6 Z";
const kEnvelope = "M4.5 6.2 H19.5 C20 6.2 20.3 6.5 20.3 7 V17 C20.3 17.5 20 17.8 19.5 17.8 H4.5 C4 17.8 3.7 17.5 3.7 17 V7 C3.7 6.5 4 6.2 4.5 6.2 Z M4.2 7.2 C7.5 10 10 12.2 12 13.2 C14 12.2 16.5 10 19.8 7.2";
const kCal = "M5.2 5.8 H18.8 C19.6 5.8 20.2 6.4 20.2 7.2 V18.6 C20.2 19.4 19.6 20 18.8 20 H5.2 C4.4 20 3.8 19.4 3.8 18.6 V7.2 C3.8 6.4 4.4 5.8 5.2 5.8 Z M3.9 10.4 H20.1 M8.2 3.6 V7.4 M15.8 3.6 V7.4";
const kShield = "M12 3.8 L19.4 6.4 V12 C19.4 16 16.2 19 12 20.4 C7.8 19 4.6 16 4.6 12 V6.4 Z";
const kUser = "M12 4.6 C14 4.5 15.6 6 15.6 8 C15.6 10 14 11.6 12 11.5 C10 11.4 8.4 9.9 8.4 8 C8.4 6 10 4.7 12 4.6 Z M4.8 19.6 C5 15.8 8 13.8 12 13.8 C16 13.8 19 15.8 19.2 19.6";
const kFile = "M6.6 3.8 H13.6 L18.8 9 V19 C18.8 19.8 18.2 20.2 17.6 20.2 H6.6 C5.8 20.2 5.2 19.6 5.2 18.8 V5.2 C5.2 4.4 5.8 3.8 6.6 3.8 Z M13.4 4 V9.2 H18.6";
const kClock = `${kRing} M12 7.8 V12.2 L15 14`;
const kLock = "M6.2 11 H17.8 C18.4 11 18.8 11.4 18.8 12 V19 C18.8 19.6 18.4 20 17.8 20 H6.2 C5.6 20 5.2 19.6 5.2 19 V12 C5.2 11.4 5.6 11 6.2 11 Z";
const kBell = "M6.2 16.8 C7.4 15.6 7.6 14 7.6 11.4 C7.6 8.6 9.4 6.4 12 6.4 C14.6 6.4 16.4 8.6 16.4 11.4 C16.4 14 16.6 15.6 17.8 16.8 H6.2 Z M12 4.2 V6.4 M10.4 19.6 C11.2 20.4 12.8 20.4 13.6 19.6";
const kBubble = "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V14.7 C19.9 15.6 19.3 16.2 18.4 16.2 H9.8 L5.2 20 V16.2 C4.6 16 4.1 15.5 4.1 14.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z";
const kPhone = "M5.4 4.4 H9 L10.6 8.8 L8.6 10.2 C9.6 12.4 11.6 14.4 13.8 15.4 L15.2 13.4 L19.6 15 V18.6 C19.6 19.2 19.2 19.6 18.6 19.6 C11 19.2 4.8 13 4.4 5.4 C4.4 4.8 4.8 4.4 5.4 4.4 Z";
const kVideo = "M4.6 7 H13.6 C14.6 7 15.4 7.8 15.4 8.8 V15.2 C15.4 16.2 14.6 17 13.6 17 H4.6 C3.8 17 3.4 16.6 3.4 15.8 V8.2 C3.4 7.4 3.8 7 4.6 7 Z M15.4 10.4 L20.4 7.6 V16.4 L15.4 13.6";
const kMic = "M12 3.8 C13.6 3.8 14.8 5 14.8 6.6 V11.6 C14.8 13.2 13.6 14.4 12 14.4 C10.4 14.4 9.2 13.2 9.2 11.6 V6.6 C9.2 5 10.4 3.8 12 3.8 Z M5.8 11 C6 14.6 8.6 17 12 17 C15.4 17 18 14.6 18.2 11 M12 17.2 V20.4";
const kList = "M8.4 6.6 H20 M8.4 12 H20 M8.4 17.4 H20";
const kSlash = "M4.6 4.6 L19.4 19.4";
const kEye = "M3 12 C5.4 8 8.4 6.2 12 6.2 C15.6 6.2 18.6 8 21 12 C18.6 16 15.6 17.8 12 17.8 C8.4 17.8 5.4 16 3 12 Z";
const kTag = "M12.8 4 H19 C19.6 4 20 4.4 20 5 V11.2 L11.6 19.6 C11.2 20 10.6 20 10.2 19.6 L4.4 13.8 C4 13.4 4 12.8 4.4 12.4 Z M16 8 H16.2";
const kPencil = "M4.2 19.8 L5.2 15.6 L15.6 5.2 C16.4 4.4 17.6 4.4 18.4 5.2 L18.9 5.7 C19.7 6.5 19.7 7.7 18.9 8.5 L8.5 18.8 Z M13.8 7 L17.1 10.3";
const kCog = "M12 3.4 V5.4 M12 18.6 V20.6 M3.4 12 H5.4 M18.6 12 H20.6 M6 6 L7.4 7.4 M16.6 16.6 L18 18 M6 18 L7.4 16.6 M16.6 7.4 L18 6 M12 8.8 C13.8 8.8 15.2 10.2 15.2 12 C15.2 13.8 13.8 15.2 12 15.2 C10.2 15.2 8.8 13.8 8.8 12 C8.8 10.2 10.2 8.8 12 8.8 Z";
const kArrowR = "M4.6 12 C9 11.9 15 12.1 19.4 12 M14 6.6 C16 8.8 17.6 10.4 19.6 12 C17.6 13.6 16 15.2 14 17.4";
const kArrowL = "M19.4 12 C15 11.9 9 12.1 4.6 12 M10 6.6 C8 8.8 6.4 10.4 4.4 12 C6.4 13.6 8 15.2 10 17.4";
const kArrowU = "M12 19.4 C12.1 15 11.9 9 12 4.6 M6.6 10 C8.8 8 10.4 6.4 12 4.4 C13.6 6.4 15.2 8 17.4 10";
const kArrowD = "M12 4.6 C12.1 9 11.9 15 12 19.4 M6.6 14 C8.8 16 10.4 17.6 12 19.6 C13.6 17.6 15.2 16 17.4 14";
const kRotate = "M4.6 4.8 V9.4 H9.2 M5.2 9 C6.6 6.4 9.2 4.8 12.2 4.8 C16.4 4.8 19.6 8 19.6 12.2 C19.6 16.4 16.4 19.6 12.2 19.6 C8.8 19.6 6 17.4 5 14.4";
const kRotateCw = "M19.4 4.8 V9.4 H14.8 M18.8 9 C17.4 6.4 14.8 4.8 11.8 4.8 C7.6 4.8 4.4 8 4.4 12.2 C4.4 16.4 7.6 19.6 11.8 19.6 C15.2 19.6 18 17.4 19 14.4";
const kBox = "M5.4 4.6 H18.6 C19.2 4.6 19.6 5 19.6 5.6 V9.4 C19.6 10 19.2 10.4 18.6 10.4 H5.4 C4.8 10.4 4.4 10 4.4 9.4 V5.6 C4.4 5 4.8 4.6 5.4 4.6 Z";
const kBox2 = "M5.4 13.6 H18.6 C19.2 13.6 19.6 14 19.6 14.6 V18.4 C19.6 19 19.2 19.4 18.6 19.4 H5.4 C4.8 19.4 4.4 19 4.4 18.4 V14.6 C4.4 14 4.8 13.6 5.4 13.6 Z";

/** имя(имена через пробел) → { d: штрихи, w?: толщина, fill?: путь для залитого варианта, dots?: точки } */
const icons = {
  "x": { d: "M5.6 5.8 L18.4 18.4 M18.6 5.4 L5.8 18.6" },
  "plus": { d: "M12 4.8 C12.1 9 11.9 15 12 19.3 M4.6 12.1 C9 11.9 15 12.1 19.4 12" },
  "minus": { d: "M5 12.1 C9 11.9 15 12.2 19 11.9" },
  "check": { d: "M4.5 12.8 C6.5 14.6 8 16 9.5 17.8 C12.5 12.5 15.5 8.5 19.8 5.8" },
  "check-check check-line": { d: "M2.8 12.8 L6 16 L12 7.6 M10 15.6 L11 16.6 L19.8 5.6" },
  "chevron-down": { d: "M5.5 9 C8 11.5 10 13.5 12 15.6 C14 13.5 16.5 11 18.6 8.8" },
  "chevron-up": { d: "M5.5 15 C8 12.5 10 10.5 12 8.4 C14 10.5 16.5 13 18.6 15.2" },
  "chevron-right": { d: "M9 5.5 C11.5 8 13.5 10 15.6 12 C13.5 14 11 16.5 8.8 18.6" },
  "chevron-left": { d: "M15 5.5 C12.5 8 10.5 10 8.4 12 C10.5 14 13 16.5 15.2 18.6" },
  "chevrons-right": { d: "M6 6.5 L11.5 12 L6.2 17.5 M12.5 6.5 L18 12 L12.7 17.5" },
  "chevrons-left": { d: "M18 6.5 L12.5 12 L17.8 17.5 M11.5 6.5 L6 12 L11.3 17.5" },
  "chevrons-up-down": { d: "M7.6 9.6 L12 5.6 L16.4 9.6 M7.6 14.4 L12 18.4 L16.4 14.4" },
  "arrow-right move-right arrow-big-right circle-arrow-right": { d: kArrowR },
  "arrow-left move-left arrow-big-left": { d: kArrowL },
  "arrow-up arrow-big-up": { d: kArrowU },
  "arrow-down arrow-big-down arrow-big-down-dash": { d: kArrowD },
  "search zoom-in zoom-out": { d: "M16.4 10.2 C16.6 13.6 13.8 16.6 10.4 16.5 C7 16.4 4.4 13.6 4.6 10.2 C4.8 6.9 7.5 4.3 10.7 4.4 C14 4.5 16.2 7 16.4 10.2 Z M15.2 15.3 L20 20.2" },
  "trash-2 trash delete": { d: "M4 6.6 C8 6.3 16 6.5 20 6.4 M9.2 6.4 V4.6 C9.2 4.2 9.5 4 9.9 4 H14.1 C14.5 4 14.8 4.2 14.8 4.6 V6.4 M6.2 6.8 L7 19.2 C7.1 19.8 7.5 20.2 8.1 20.2 H15.9 C16.5 20.2 16.9 19.8 17 19.2 L17.8 6.8 M10 10.5 V16 M14 10.5 V16" },
  "pencil pen-line square-pen notebook-pen signature": { d: kPencil },
  "refresh-cw repeat-2 iteration-ccw": { d: "M19.6 12 C19.6 8 16.4 4.8 12.2 4.8 C9.6 4.8 7.6 6 6.2 7.8 M4.6 4.2 V8 H8.4 M4.4 12 C4.4 16 7.6 19.2 11.8 19.2 C14.4 19.2 16.4 18 17.8 16.2 M19.4 19.8 V16 H15.6" },
  "rotate-ccw refresh-ccw history": { d: kRotate },
  "rotate-cw": { d: kRotateCw },
  "save": { d: "M5.5 4.5 H15.8 L19.5 8.2 V18.5 C19.5 19.1 19.1 19.5 18.5 19.5 H5.5 C4.9 19.5 4.5 19.1 4.5 18.5 V5.5 C4.5 4.9 4.9 4.5 5.5 4.5 Z M8 4.8 V9 H15 V4.8 M7.5 19.4 V13.5 H16.5 V19.4" },
  "mail mails": { d: kEnvelope },
  "mail-open": { d: "M3.8 10.2 L12 4.4 L20.2 10.2 V18 C20.2 18.5 19.9 18.8 19.4 18.8 H4.6 C4.1 18.8 3.8 18.5 3.8 18 Z M4.2 10.6 C7.5 13.4 9.8 15 12 15 C14.2 15 16.5 13.4 19.8 10.6" },
  "mail-plus": { d: "M13 18 H4.5 C4 18 3.7 17.7 3.7 17.2 V7.2 C3.7 6.7 4 6.4 4.5 6.4 H19.5 C20 6.4 20.3 6.7 20.3 7.2 V12 M4.2 7.4 C7.5 10.2 10 12.4 12 13.4 C14 12.4 16.5 10.2 19.8 7.4 M19 15 V21 M16 18 H22" },
  "mail-check": { d: "M13 18 H4.5 C4 18 3.7 17.7 3.7 17.2 V7.2 C3.7 6.7 4 6.4 4.5 6.4 H19.5 C20 6.4 20.3 6.7 20.3 7.2 V12 M4.2 7.4 C7.5 10.2 10 12.4 12 13.4 C14 12.4 16.5 10.2 19.8 7.4 M15.4 17.6 L17.6 19.8 L21.4 15.4" },
  "folder": { d: kFolder },
  "folder-open": { d: "M3.9 17.6 L5.6 9.6 C5.7 9 6.2 8.6 6.8 8.6 H20.2 C20.8 8.6 21.1 9 21 9.5 L19.6 17.2 C19.5 18 19 18.6 18.1 18.6 H5 C4.4 18.6 3.9 18.2 3.9 17.6 Z M3.9 17.4 V6.4 C3.9 5.7 4.4 5.2 5 5.2 H9.2 L11.2 7.2 H17.6 C18.3 7.2 18.7 7.6 18.7 8.4" },
  "folder-plus": { d: `${kFolder} M12 10.8 V15.4 M9.7 13.1 H14.3` },
  "folder-dot folder-sync folder-cog": { d: `${kFolder} M12 12.8 H12.2`, w: 2.6 },
  "folder-input": { d: `${kFolder} M8.8 13 H15 M12.8 10.8 L15 13 L12.8 15.2` },
  "inbox": { d: "M4.6 13.4 L6.6 5.8 C6.7 5.4 7 5.2 7.4 5.2 H16.6 C17 5.2 17.3 5.4 17.4 5.8 L19.4 13.4 V18 C19.4 18.5 19 18.9 18.5 18.9 H5.5 C5 18.9 4.6 18.5 4.6 18 Z M4.6 13.4 H8.8 C9 15.2 10.2 16 12 16 C13.8 16 15 15.2 15.2 13.4 H19.4" },
  "archive": { d: "M4 5.4 H20 C20.5 5.4 20.8 5.7 20.8 6.2 V8.2 C20.8 8.6 20.5 8.9 20 8.9 H4 C3.5 8.9 3.2 8.6 3.2 8.2 V6.2 C3.2 5.7 3.5 5.4 4 5.4 Z M4.8 9 V18 C4.8 18.6 5.2 19 5.8 19 H18.2 C18.8 19 19.2 18.6 19.2 18 V9 M9.6 12.6 H14.4" },
  "send": { d: "M20.4 3.8 L3.8 10.6 L10.4 13.6 L13.4 20.2 Z M10.4 13.6 L20.4 3.8" },
  "reply undo-2 corner-up-left corner-down-left": { d: "M9.8 6.2 L4.4 11.4 L9.8 16.6 M4.6 11.4 H13.6 C17.4 11.4 19.6 13.6 19.6 17.8 V19" },
  "reply-all": { d: "M7.8 7 L3.4 11.6 L7.8 16.2 M11.6 7 L7.2 11.6 L11.6 16.2 M7.6 11.6 H15 C18.4 11.6 20.4 13.6 20.4 17.8 V19" },
  "forward": { d: "M14.2 6.2 L19.6 11.4 L14.2 16.6 M19.4 11.4 H10.4 C6.6 11.4 4.4 13.6 4.4 17.8 V19" },
  "undo": { d: "M8.4 4.8 L4.6 8.6 L8.4 12.4 M4.8 8.6 H14.4 C17.6 8.6 19.6 10.8 19.6 13.8 C19.6 16.8 17.6 19 14.4 19 H9" },
  "redo": { d: "M15.6 4.8 L19.4 8.6 L15.6 12.4 M19.2 8.6 H9.6 C6.4 8.6 4.4 10.8 4.4 13.8 C4.4 16.8 6.4 19 9.6 19 H15" },
  "paperclip": { d: "M20 11.2 L12.2 19 C10 21 6.8 20.8 5 18.8 C3.2 16.8 3.4 13.8 5.4 12 L13.4 4.2 C14.8 2.9 17 3 18.2 4.4 C19.5 5.8 19.4 8 18 9.2 L10 17 C9.2 17.7 8 17.7 7.4 16.9 C6.8 16.2 6.8 15 7.6 14.4 L14.8 7.4" },
  "star": { d: "M12 3.8 L14.6 9.2 L20.4 9.9 L16.1 13.9 L17.3 19.8 L12 16.9 L6.7 19.8 L7.9 13.9 L3.6 9.9 L9.4 9.2 Z", fill: true },
  "flag": { d: "M5.4 20.2 V4.4 M5.8 5 C8.6 3.8 10.6 6.4 13.4 5.4 C15.4 4.7 17 4.6 18.6 5.2 V13.4 C16.8 12.8 15.2 13 13.2 13.8 C10.4 14.8 8.4 12.2 5.8 13.4", fill: true },
  "flag-off": { d: `M5.4 20.2 V4.4 M5.8 5 C8.6 3.8 10.6 6.4 13.4 5.4 C15.4 4.7 17 4.6 18.6 5.2 V13.4 C16.8 12.8 15.2 13 13.2 13.8 C10.4 14.8 8.4 12.2 5.8 13.4 ${kSlash}` },
  "circle circle-dashed circle-off circle-pause": { d: kRing, fill: true },
  "circle-dot": { d: `${kRing} M12 12 H12.2`, w: 3 },
  "circle-alert": { d: `${kRing} M12 8 V12.6 M12 15.8 V16`, w: 1.7 },
  "circle-check": { d: `${kRing} M8.2 12.4 L11 15 L16 9.4` },
  "circle-x ban octagon-x": { d: `${kRing} M9 9 L15 15 M15 9 L9 15` },
  "circle-plus": { d: `${kRing} M12 8.6 V15.4 M8.6 12 H15.4` },
  "circle-help circle-question-mark badge-question-mark": { d: `${kRing} M9.6 9.6 C9.8 8.2 11 7.6 12.1 7.7 C13.4 7.8 14.5 8.8 14.3 10.1 C14.1 11.6 12 11.8 12 13.4 M12 16.2 V16.4` },
  "info": { d: `${kRing} M12 11 V16 M12 7.8 V8` },
  "triangle-alert siren": { d: "M10.6 5 C11.2 4 12.8 4 13.4 5 L20.6 17.6 C21.2 18.7 20.4 19.8 19.2 19.8 H4.8 C3.6 19.8 2.8 18.7 3.4 17.6 Z M12 9.6 V14 M12 16.8 V17" },
  "calendar calendar-1": { d: kCal },
  "calendar-days calendar-range": { d: `${kCal} M8.2 14 H8.4 M12 14 H12.2 M15.6 14 H15.8 M8.2 17 H8.4 M12 17 H12.2` },
  "calendar-plus": { d: `${kCal} M12 12.6 V17.6 M9.5 15.1 H14.5` },
  "calendar-check": { d: `${kCal} M9 15 L11 17 L15 12.8` },
  "calendar-clock": { d: `${kCal} M12 12 V15.2 L14 16.6` },
  "clock clock-3 clock-8 alarm-clock hourglass": { d: kClock },
  "user user-round square-user-round circle-user-round contact-round book-user user-check user-plus user-search": { d: kUser },
  "users users-round": { d: "M9.4 5 C11 5 12.2 6.2 12.2 7.8 C12.2 9.4 11 10.6 9.4 10.6 C7.8 10.6 6.6 9.4 6.6 7.8 C6.6 6.2 7.8 5 9.4 5 Z M3.4 18.6 C3.6 15.6 6 14 9.4 14 C12.8 14 15.2 15.6 15.4 18.6 M15.4 5.4 C16.8 5.6 17.8 6.6 17.8 8 C17.8 9.4 16.8 10.4 15.4 10.6 M17.2 14.2 C19.4 14.8 20.4 16.4 20.6 18.4" },
  "settings": { d: kCog },
  "settings-2 sliders-horizontal": { d: "M4 7 H20 M4 17 H20 M9 4.6 C10.4 4.6 11.4 5.6 11.4 7 C11.4 8.4 10.4 9.4 9 9.4 C7.6 9.4 6.6 8.4 6.6 7 C6.6 5.6 7.6 4.6 9 4.6 Z M15 14.6 C16.4 14.6 17.4 15.6 17.4 17 C17.4 18.4 16.4 19.4 15 19.4 C13.6 19.4 12.6 18.4 12.6 17 C12.6 15.6 13.6 14.6 15 14.6 Z" },
  "ellipsis": { d: "M6 12 H6.2 M12 12 H12.2 M18 12 H18.2", w: 2.8 },
  "ellipsis-vertical": { d: "M12 6 V6.2 M12 12 V12.2 M12 18 V18.2", w: 2.8 },
  "dot": { d: "M12 12 H12.2", w: 3.4 },
  "eye": { d: `${kEye} M12 9.4 C13.4 9.4 14.6 10.6 14.6 12 C14.6 13.4 13.4 14.6 12 14.6 C10.6 14.6 9.4 13.4 9.4 12 C9.4 10.6 10.6 9.4 12 9.4 Z` },
  "eye-off": { d: `${kEye} ${kSlash}` },
  "lock lock-keyhole file-lock": { d: `${kLock} M8 11 V8 C8 5.8 9.8 4.2 12 4.2 C14.2 4.2 16 5.8 16 8 V11 M12 15 V16.4` },
  "lock-open": { d: `${kLock} M8 11 V8 C8 5.8 9.8 4.2 12 4.2 C13.8 4.2 15.2 5.2 15.8 6.6` },
  "key-round": { d: "M8.4 11.8 C10.4 11.8 12 13.4 12 15.4 C12 17.4 10.4 19 8.4 19 C6.4 19 4.8 17.4 4.8 15.4 C4.8 13.4 6.4 11.8 8.4 11.8 Z M11 12.8 L19.6 4.4 M16.4 7.6 L18.8 10" },
  "link": { d: "M10.4 13.6 C8.8 12 8.8 10 10.2 8.6 L13.4 5.4 C14.8 4 17 4 18.4 5.4 C19.8 6.8 19.8 9 18.4 10.4 L17 11.8 M13.6 10.4 C15.2 12 15.2 14 13.8 15.4 L10.6 18.6 C9.2 20 7 20 5.6 18.6 C4.2 17.2 4.2 15 5.6 13.6 L7 12.2" },
  "unlink": { d: "M10.4 13.6 C8.8 12 8.8 10 10.2 8.6 L13.4 5.4 C14.8 4 17 4 18.4 5.4 M13.6 10.4 C15.2 12 15.2 14 13.8 15.4 L10.6 18.6 C9.2 20 7 20 5.6 18.6 M4.6 4.6 L19.4 19.4" },
  "copy files": { d: "M10.4 9 H18.6 C19.4 9 20 9.6 20 10.4 V18.6 C20 19.4 19.4 20 18.6 20 H10.4 C9.6 20 9 19.4 9 18.6 V10.4 C9 9.6 9.6 9 10.4 9 Z M5.8 15 C5 15 4.4 14.4 4.4 13.6 V5.8 C4.4 5 5 4.4 5.8 4.4 H13.6 C14.4 4.4 15 5 15 5.8" },
  "external-link": { d: "M13.4 4.6 H19.4 V10.6 M19 5 L10.6 13.4 M17.6 14 V18.4 C17.6 19.2 17 19.8 16.2 19.8 H5.8 C5 19.8 4.4 19.2 4.4 18.4 V8 C4.4 7.2 5 6.6 5.8 6.6 H10" },
  "printer": { d: "M7 8.2 V4.6 H17 V8.2 M7 17.6 H5.4 C4.6 17.6 4 17 4 16.2 V9.6 C4 8.8 4.6 8.2 5.4 8.2 H18.6 C19.4 8.2 20 8.8 20 9.6 V16.2 C20 17 19.4 17.6 18.6 17.6 H17 M7 14.4 H17 V20 H7 Z" },
  "tag tags": { d: kTag },
  "download file-down hard-drive-download cloud-download": { d: "M12 4.4 V15 M7 10.4 L12 15.4 L17 10.4 M4.6 19.4 H19.4" },
  "upload": { d: "M12 15.4 V4.8 M7 9.6 L12 4.6 L17 9.6 M4.6 19.4 H19.4" },
  "share share-2": { d: "M12 15 V4.4 M7.6 8.4 L12 4 L16.4 8.4 M5.4 12 V18.6 C5.4 19.4 6 20 6.8 20 H17.2 C18 20 18.6 19.4 18.6 18.6 V12" },
  "globe": { d: `${kRing} M4.4 12 H19.6 M12 4.2 C9.4 7 9.4 17 12 19.8 M12 4.2 C14.6 7 14.6 17 12 19.8` },
  "languages": { d: "M4 6.4 H13 M8.6 4.4 V6.4 M6 6.4 C6.6 9.6 8.6 12 11.6 13.4 M11 6.4 C10.4 9.8 8 12.4 4.6 13.8 M12.6 19.6 L16.4 10.6 L20.2 19.6 M13.8 17 H19" },
  "shield shield-question shield-question-mark": { d: kShield },
  "shield-check": { d: `${kShield} M8.8 12 L11 14.2 L15.4 9.4` },
  "shield-x": { d: `${kShield} M9.6 9.6 L14.4 14.4 M14.4 9.6 L9.6 14.4` },
  "shield-off": { d: `${kShield} ${kSlash}` },
  "shield-alert": { d: `${kShield} M12 8.4 V12.4 M12 15.2 V15.4` },
  "server unplug server-crash": { d: `${kBox} M8 7.6 H8.2 ${kBox2} M8 16.4 H8.2` },
  "phone phone-call phone-incoming phone-outgoing phone-missed": { d: kPhone },
  "video": { d: kVideo },
  "video-off": { d: `${kVideo} ${kSlash}` },
  "mic": { d: kMic },
  "mic-off": { d: `${kMic} ${kSlash}` },
  "bell bell-ring": { d: kBell },
  "bell-off": { d: `${kBell} ${kSlash}` },
  "list list-filter table-of-contents": { d: `${kList} M4.4 6.6 H4.6 M4.4 12 H4.6 M4.4 17.4 H4.6` },
  "list-checks": { d: "M10.4 6.6 H20 M10.4 12 H20 M10.4 17.4 H20 M3.6 6.4 L5 7.8 L7.4 5 M3.6 12 L5 13.4 L7.4 10.6 M3.6 17.6 L5 19 L7.4 16.2" },
  "list-plus": { d: "M4.4 6.6 H15 M4.4 12 H11 M4.4 17.4 H11 M17 12.6 V19 M13.8 15.8 H20.2" },
  "list-ordered": { d: "M10 6.6 H20 M10 12 H20 M10 17.4 H20 M4.4 5 L5.6 4.4 V8.4 M4.2 12 C4.2 11 6.2 11 6.2 12.2 C6.2 13 4.2 14 4.2 14.6 H6.4 M4.2 16.6 H6 L5 17.8 C6.2 17.8 6.4 19.6 4.4 19.6" },
  "file file-plus file-text": { d: `${kFile} M8.6 13 H15.6 M8.6 16.4 H14` },
  "image image-plus": { d: "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V17.7 C19.9 18.6 19.3 19.2 18.4 19.2 H5.6 C4.7 19.2 4.1 18.6 4.1 17.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z M4.4 17 L9.2 12 L13.2 16 L15.4 13.8 L19.6 17.6 M8.4 8.2 H8.6" },
  "smile": { d: `${kRing} M8.6 14 C9.6 15.8 14.4 15.8 15.4 14 M9.4 9.8 H9.6 M14.4 9.8 H14.6` },
  "frown": { d: `${kRing} M8.6 15.8 C9.6 14 14.4 14 15.4 15.8 M9.4 9.8 H9.6 M14.4 9.8 H14.6` },
  "message-square message-circle": { d: kBubble },
  "message-square-text": { d: `${kBubble} M8 9 H16 M8 12 H13` },
  "message-square-share": { d: `${kBubble} M9 11.6 H15 M13 9.6 L15 11.6 L13 13.6` },
  "home house": { d: "M4 11.4 L12 4.4 L20 11.4 M6 10 V19 C6 19.6 6.4 20 7 20 H17 C17.6 20 18 19.6 18 19 V10 M10 20 V14.6 H14 V20" },
  "sun": { d: "M12 8.2 C14.2 8.2 15.8 9.8 15.8 12 C15.8 14.2 14.2 15.8 12 15.8 C9.8 15.8 8.2 14.2 8.2 12 C8.2 9.8 9.8 8.2 12 8.2 Z M12 3.6 V5.4 M12 18.6 V20.4 M3.6 12 H5.4 M18.6 12 H20.4 M6 6 L7.2 7.2 M16.8 16.8 L18 18 M6 18 L7.2 16.8 M16.8 7.2 L18 6" },
  "moon": { d: "M19.6 14.6 C18.4 15.2 17 15.6 15.6 15.6 C11.8 15.6 8.8 12.6 8.8 8.8 C8.8 7.4 9.2 6 9.8 4.8 C6.6 5.8 4.4 8.6 4.4 12 C4.4 16 7.8 19.4 11.8 19.4 C15.2 19.4 18.4 17.6 19.6 14.6 Z" },
  "pin": { d: "M12 20.4 V14.4 M8.2 4.6 H15.8 L15 10 C16.6 11 17.6 12.4 17.6 14.4 H6.4 C6.4 12.4 7.4 11 9 10 Z" },
  "map-pin": { d: "M12 20.2 C8 15.6 5.8 12.6 5.8 9.6 C5.8 6.4 8.4 3.8 12 3.8 C15.6 3.8 18.2 6.4 18.2 9.6 C18.2 12.6 16 15.6 12 20.2 Z M12 8.2 C12.8 8.2 13.6 9 13.6 9.8 C13.6 10.6 12.8 11.4 12 11.4 C11.2 11.4 10.4 10.6 10.4 9.8 C10.4 9 11.2 8.2 12 8.2 Z" },
  "chart-column activity": { d: "M4.6 4.6 V19.4 H19.4 M9 16 V11 M13 16 V7.4 M17 16 V12.6" },
  "code-xml code": { d: "M8.2 7.6 L3.6 12 L8.2 16.4 M15.8 7.6 L20.4 12 L15.8 16.4 M13.4 5.6 L10.6 18.4" },
  "panel-left-open panel-left-close panel-left layout-panel-left": { d: "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V17.7 C19.9 18.6 19.3 19.2 18.4 19.2 H5.6 C4.7 19.2 4.1 18.6 4.1 17.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z M9.4 5 V19" },
  "panel-right panel-right-open panel-right-close": { d: "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V17.7 C19.9 18.6 19.3 19.2 18.4 19.2 H5.6 C4.7 19.2 4.1 18.6 4.1 17.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z M14.6 5 V19" },
  "maximize-2 maximize expand": { d: "M14 4.6 H19.4 V10 M19.2 4.8 L13.2 10.8 M10 19.4 H4.6 V14 M4.8 19.2 L10.8 13.2" },
  "minimize-2 minimize shrink": { d: "M19 9.4 H14.6 V5 M14.8 9.2 L20 4 M5 14.6 H9.4 V19 M9.2 14.8 L4 20" },
  "grip-vertical grip": { d: "M9 6 H9.2 M15 6 H15.2 M9 12 H9.2 M15 12 H15.2 M9 18 H9.2 M15 18 H15.2", w: 2.6 },
  "loader-circle": { d: "M20 12 C20 16.4 16.4 20 12 20 C7.6 20 4 16.4 4 12 C4 7.6 7.6 4 12 4" },
  "bold": { d: "M7.6 4.8 V19 M7.6 4.8 H13 C15 4.8 16.4 6 16.4 7.8 C16.4 9.6 15 10.8 13 10.8 H7.6 M7.6 10.8 H14 C16 10.8 17.4 12.2 17.4 14.2 C17.4 16.2 16 19 14 19 H7.6" },
  "italic": { d: "M10 4.8 H17.4 M6.6 19.2 H14 M14.6 4.8 L9.4 19.2" },
  "underline": { d: "M7.4 4.4 V11 C7.4 13.8 9.4 15.6 12 15.6 C14.6 15.6 16.6 13.8 16.6 11 V4.4 M5.4 19.6 H18.6" },
  "strikethrough": { d: "M16.6 7.6 C16 5.8 14.2 5 12.2 5 C9.6 5 8 6.2 8 8 C8 9.8 9.6 10.6 12 11.4 M4.6 12 H19.4 M8 15.6 C8.4 17.6 10 19 12.4 19 C14.8 19 16.4 17.8 16.4 16 C16.4 14.6 15.4 13.6 14 13" },
  "align-left": { d: "M4.6 6.4 H19.4 M4.6 10.6 H13.4 M4.6 14.8 H19.4 M4.6 19 H13" },
  "align-right": { d: "M4.6 6.4 H19.4 M10.6 10.6 H19.4 M4.6 14.8 H19.4 M11 19 H19.4" },
  "align-center": { d: "M4.6 6.4 H19.4 M7.6 10.6 H16.4 M4.6 14.8 H19.4 M8 19 H16" },
  "align-justify": { d: "M4.6 6.4 H19.4 M4.6 10.8 H19.4 M4.6 15.2 H19.4 M4.6 19.6 H19.4" },
  "indent-increase": { d: "M4.6 5.4 H19.4 M11 10 H19.4 M11 14.4 H19.4 M4.6 19 H19.4 M4.6 9.6 L7.6 12.2 L4.6 14.8" },
  "indent-decrease": { d: "M4.6 5.4 H19.4 M11 10 H19.4 M11 14.4 H19.4 M4.6 19 H19.4 M7.6 9.6 L4.6 12.2 L7.6 14.8" },
  "table table-properties": { d: "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V17.7 C19.9 18.6 19.3 19.2 18.4 19.2 H5.6 C4.7 19.2 4.1 18.6 4.1 17.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z M4.2 10.2 H19.8 M4.2 14.8 H19.8 M10 5 V19" },
  "volume-2": { d: "M4.6 9.6 H8 L12.4 5.6 V18.4 L8 14.4 H4.6 Z M15.6 9.4 C16.8 10.6 16.8 13.4 15.6 14.6 M18 7.4 C20.4 9.8 20.4 14.2 18 16.6" },
  "log-out": { d: "M9.4 4.8 H6 C5.2 4.8 4.6 5.4 4.6 6.2 V17.8 C4.6 18.6 5.2 19.2 6 19.2 H9.4 M14 7.6 L18.8 12 L14 16.4 M18.6 12 H9.6" },
  "log-in": { d: "M14.6 4.8 H18 C18.8 4.8 19.4 5.4 19.4 6.2 V17.8 C19.4 18.6 18.8 19.2 18 19.2 H14.6 M10 7.6 L14.8 12 L10 16.4 M14.6 12 H5.4" },
  "door-open": { d: "M4.6 19.6 H19.4 M6.6 19.4 V4.8 H15.4 V19.4 M15.4 6.6 L18 7.4 V19.4 M12.4 12 H12.6", w: 1.7 },
  "sparkles sparkle zap lightbulb": { d: "M12 3.8 C12.4 8.2 14.8 11 19.6 12 C14.8 13 12.4 15.8 12 20.2 C11.6 15.8 9.2 13 4.4 12 C9.2 11 11.6 8.2 12 3.8 Z" },
  "building-2 briefcase": { d: "M6.4 20 V5.4 C6.4 4.8 6.8 4.4 7.4 4.4 H14.6 C15.2 4.4 15.6 4.8 15.6 5.4 V20 M15.6 9.8 H17.6 C18.2 9.8 18.6 10.2 18.6 10.8 V20 M4.4 20 H20 M9.4 8 H9.6 M12.4 8 H12.6 M9.4 12 H9.6 M12.4 12 H12.6 M9.4 16 H9.6 M12.4 16 H12.6", w: 1.7 },
  "wifi-off cloud-off": { d: `M6.4 17.6 C3.8 17.2 3.2 12.6 6.6 11.6 C7.2 8 11.6 6.2 14.4 8.8 C17.6 8.6 19.6 12 17.8 14.6 C18.8 16.6 17.2 17.8 15.6 17.6 H6.4 ${kSlash}` },
  "cloud cloudy cloud-moon": { d: "M6.4 17.6 C3.8 17.2 3.2 12.6 6.6 11.6 C7.2 8 11.6 6.2 14.4 8.8 C17.6 8.6 19.6 12 17.8 14.6 C18.8 16.6 17.2 17.8 15.6 17.6 H6.4 Z" },
  "sticky-note": { d: "M6.2 4.8 H17.8 C18.6 4.8 19.2 5.4 19.2 6.2 V13.6 L13.6 19.2 H6.2 C5.4 19.2 4.8 18.6 4.8 17.8 V6.2 C4.8 5.4 5.4 4.8 6.2 4.8 Z M13.4 19 V14 H19" },
  "text-quote quote": { d: "M4.6 6.4 H19.4 M4.6 11.4 H12 M4.6 16.4 H19.4 M15.6 10 L14.2 13.4 M18.6 10 L17.2 13.4" },
  "app-window monitor tv-minimal smartphone": { d: "M5.6 5 H18.4 C19.3 5 19.9 5.6 19.9 6.5 V16.5 C19.9 17.4 19.3 18 18.4 18 H5.6 C4.7 18 4.1 17.4 4.1 16.5 V6.5 C4.1 5.6 4.7 5 5.6 5 Z M9 20.4 H15 M12 18.2 V20.2" },
  "scissors": { d: "M7.2 8.8 C8.6 8.8 9.6 7.8 9.6 6.4 C9.6 5 8.6 4 7.2 4 C5.8 4 4.8 5 4.8 6.4 C4.8 7.8 5.8 8.8 7.2 8.8 Z M7.2 20 C8.6 20 9.6 19 9.6 17.6 C9.6 16.2 8.6 15.2 7.2 15.2 C5.8 15.2 4.8 16.2 4.8 17.6 C4.8 19 5.8 20 7.2 20 Z M9 8 L19.6 17.4 M9 16 L19.6 6.6" },
  "grid-2x2 grid-3x3 layout-grid layout-dashboard boxes grid-2x2-check": { d: "M4.6 4.6 H10.8 V10.8 H4.6 Z M13.2 4.6 H19.4 V10.8 H13.2 Z M4.6 13.2 H10.8 V19.4 H4.6 Z M13.2 13.2 H19.4 V19.4 H13.2 Z" },
  "rows-2 columns-2 columns-4 separator-horizontal panel-top": { d: "M5.6 4.8 H18.4 C19.3 4.8 19.9 5.4 19.9 6.3 V17.7 C19.9 18.6 19.3 19.2 18.4 19.2 H5.6 C4.7 19.2 4.1 18.6 4.1 17.7 V6.3 C4.1 5.4 4.7 4.8 5.6 4.8 Z M4.2 12 H19.8" },
};

const kStroke = style.stroke;

/* «Чертёжная» геометрия для ledger: кривые Безье → ломаные (круг становится многоугольником,
 * скруглённый угол — фаской). Команды в данных только абсолютные: M L H V C Z. */
function angular(d) {
  const tokens = d.match(/[MLHVCZ]|-?\d*\.?\d+/g) ?? [];
  const out = [];
  let i = 0, cx = 0, cy = 0, sx = 0, sy = 0, cmd = "";
  const num = () => parseFloat(tokens[i++]);
  const fmt = n => +n.toFixed(2);
  while (i < tokens.length) {
    if (/[MLHVCZ]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === "Z") { out.push("Z"); cx = sx; cy = sy; continue; }
    if (cmd === "M") { cx = num(); cy = num(); sx = cx; sy = cy; out.push(`M${fmt(cx)} ${fmt(cy)}`); cmd = "L"; }
    else if (cmd === "L") { cx = num(); cy = num(); out.push(`L${fmt(cx)} ${fmt(cy)}`); }
    else if (cmd === "H") { cx = num(); out.push(`H${fmt(cx)}`); }
    else if (cmd === "V") { cy = num(); out.push(`V${fmt(cy)}`); }
    else if (cmd === "C") {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x = num(), y = num();
      if (Math.hypot(x - cx, y - cy) > 3.2) {
        const mx = (cx + 3 * x1 + 3 * x2 + x) / 8, my = (cy + 3 * y1 + 3 * y2 + y) / 8;
        out.push(`L${fmt(mx)} ${fmt(my)}`);
      }
      out.push(`L${fmt(x)} ${fmt(y)}`);
      cx = x; cy = y;
    }
  }
  return out.join(" ");
}

function svg(inner, fill, width) {
  const attrs = fill
    ? `fill="#000" stroke="#000" stroke-width="${style.fillW}"`
    : theme === "ledger" && /Z/.test(inner)
      ? `fill="#000" fill-opacity="0.22" stroke="#000" stroke-width="${width}"`
      : `fill="none" stroke="#000" stroke-width="${width}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${attrs} stroke-linecap="${style.cap}" stroke-linejoin="${style.join}"><path d="${theme === "ledger" ? angular(inner) : inner}"/></svg>`;
}

function url(markup) {
  return `url("data:image/svg+xml,${encodeURIComponent(markup).replace(/'/g, "%27").replace(/"/g, "%22")}")`;
}

const scope = `:root[data-style="${theme}"] :is(.main-window:not(.mobile), .standalone-window)`;
const pre = "--pk-bg: currentColor; --pk-d: none; filter: none; stroke: none;";
const names = [];
const rules = [];
const filledRules = [];
for (const [key, icon] of Object.entries(icons)) {
  for (const name of key.split(" ")) {
    names.push(name);
    const sketch = theme === "pencil" ? pencilGlyphs.get(name) : undefined;
    if (sketch) {
      rules.push(`${scope} svg.lucide-${name} { --pk: ${url(svg(sketch, false, kStroke))}; ${pre} }`);
      continue;
    }
    const glyph = theme === "ledger" ? ledgerGlyphs.get(name) : undefined;
    if (glyph) {
      const solid = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" fill-rule="evenodd" d="${glyph}"/></svg>`;
      rules.push(`${scope} svg.lucide-${name} { --pk: ${url(solid)}; ${pre} }`);
      continue;
    }
    rules.push(`${scope} svg.lucide-${name} { --pk: ${url(svg(icon.d, false, icon.w ? +(icon.w * kStroke / 1.7).toFixed(2) : kStroke))}; ${pre} }`);
    if (icon.fill) {
      filledRules.push(`${scope} svg.lucide-${name}[fill]:not([fill="none"]) { --pk: ${url(svg(icon.d, true))}; }`);
    }
  }
}

if (theme === "pencil") {
  for (const [name, d] of pencilGlyphs) {
    if (names.includes(name)) continue;
    names.push(name);
    rules.push(`${scope} svg.lucide-${name} { --pk: ${url(svg(d, false, kStroke))}; ${pre} }`);
  }
}
if (theme === "ledger") {
  for (const [name, glyph] of ledgerGlyphs) {
    if (names.includes(name)) continue;
    names.push(name);
    const solid = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#000" fill-rule="evenodd" d="${glyph}"/></svg>`;
    rules.push(`${scope} svg.lucide-${name} { --pk: ${url(solid)}; ${pre} }`);
  }
}

const css = `/* Автоматически: node desktop/scripts/gen-pencil-icons.mjs ${theme}. Не править руками.
 * Набор «рисованных» значков оформления «${theme === "ledger" ? "Журнал" : "Карандаш"}»: форма значка берётся из маски вместо
 * штрихов lucide, цвет — currentColor. Только под :root[data-style="${theme}"]. */

${scope} svg.lucide-icon > * {
  display: var(--pk-d, inline);
}

${scope} svg.lucide-icon {
  background-color: var(--pk-bg, transparent);
  -webkit-mask: var(--pk, none) center / contain no-repeat;
  mask: var(--pk, none) center / contain no-repeat;
}

${rules.join("\n")}
${filledRules.join("\n")}
`;
fs.writeFileSync(out, css);
console.log(`${names.length} значков, ${(css.length / 1024).toFixed(0)} КБ → ${path.relative(process.cwd(), out)}`);
