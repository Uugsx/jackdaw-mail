import type { BrowserWindow, Rectangle } from "electron";
import { readFileSync, writeFileSync, renameSync } from "fs";

/** Окна, рамку которых запоминаем отдельно друг от друга. */
export type RememberedWindowKind = "compose" | "message";

export interface SavedWindowFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

export interface WindowFrameDefaults {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
}

export interface NormalizedWindowFrame {
  /** Не задано — Electron сам ставит окно по центру основного экрана. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

/** Сдвиг каждого следующего одновременно открытого окна того же вида. */
export const windowCascadeStep = 26;
/** Сколько окна должно оставаться на экране, чтобы рамка считалась видимой. */
const minVisibleWidth = 120;
const minVisibleHeight = 60;
const saveDebounceMs = 400;

function isFiniteNumber(value: unknown): value is number {
  return typeof value == "number" && Number.isFinite(value);
}

export function isSavedWindowFrame(value: unknown): value is SavedWindowFrame {
  if (!value || typeof value != "object") {
    return false;
  }
  const frame = value as Record<string, unknown>;
  return isFiniteNumber(frame.x) && isFiniteNumber(frame.y) &&
    isFiniteNumber(frame.width) && isFiniteNumber(frame.height) &&
    frame.width > 0 && frame.height > 0 &&
    (frame.maximized === undefined || typeof frame.maximized == "boolean");
}

function intersectionArea(a: Rectangle, b: Rectangle): { width: number, height: number } {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Превращает сохранённую рамку в рамку для нового окна.
 * - Нет сохранённой или она испорчена — размер по умолчанию, по центру.
 * - Рамка не видна ни на одном подключённом экране (монитор отключили) —
 *   сохранённый размер, по центру основного экрана.
 * - Размер не больше рабочей области экрана и не меньше минимального.
 * - `cascadeIndex` > 0 — окно сдвигается вниз-вправо, чтобы не лечь
 *   ровно поверх уже открытого окна того же вида.
 */
export function normalizeWindowFrame(
  saved: unknown,
  workAreas: Rectangle[],
  primaryWorkArea: Rectangle,
  defaults: WindowFrameDefaults,
  cascadeIndex = 0,
): NormalizedWindowFrame {
  if (!isSavedWindowFrame(saved)) {
    return { width: defaults.width, height: defaults.height, maximized: false };
  }
  const visible = workAreas
    .map(area => ({ area, overlap: intersectionArea(saved, area) }))
    .filter(entry => entry.overlap.width >= Math.min(minVisibleWidth, saved.width) &&
      entry.overlap.height >= Math.min(minVisibleHeight, saved.height))
    .sort((a, b) => b.overlap.width * b.overlap.height - a.overlap.width * a.overlap.height)[0];
  const area = visible?.area ?? primaryWorkArea;
  const width = Math.round(clamp(saved.width, defaults.minWidth, area.width));
  const height = Math.round(clamp(saved.height, defaults.minHeight, area.height));
  let x = visible ? saved.x : area.x + (area.width - width) / 2;
  let y = visible ? saved.y : area.y + (area.height - height) / 2;
  const offset = Math.max(0, Math.floor(cascadeIndex)) * windowCascadeStep;
  x += offset;
  y += offset;
  // Каскад вышел за правый/нижний край — начинаем лесенку с угла экрана.
  if (offset > 0 && x + width > area.x + area.width) {
    x = area.x + (offset % Math.max(1, area.width - width + 1));
  }
  if (offset > 0 && y + height > area.y + area.height) {
    y = area.y + (offset % Math.max(1, area.height - height + 1));
  }
  x = clamp(x, area.x, area.x + area.width - width);
  y = clamp(y, area.y, area.y + area.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height, maximized: saved.maximized === true };
}

type FrameStore = Partial<Record<RememberedWindowKind, SavedWindowFrame>>;

/** Рамки окон в JSON-файле профиля. Ошибки чтения/записи не мешают работе окон. */
export class WindowFrameStore {
  private frames: FrameStore | null = null;

  constructor(private readonly filePath: string) {
  }

  get(kind: RememberedWindowKind): SavedWindowFrame | undefined {
    const frame = this.load()[kind];
    return isSavedWindowFrame(frame) ? frame : undefined;
  }

  set(kind: RememberedWindowKind, frame: SavedWindowFrame): void {
    const frames = this.load();
    frames[kind] = frame;
    try {
      const tmpPath = this.filePath + ".tmp";
      writeFileSync(tmpPath, JSON.stringify(frames));
      renameSync(tmpPath, this.filePath);
    } catch (ex) {
      console.error("Could not save window frame", ex);
    }
  }

  private load(): FrameStore {
    if (!this.frames) {
      try {
        const parsed = JSON.parse(readFileSync(this.filePath, "utf8"));
        this.frames = parsed && typeof parsed == "object" ? parsed : {};
      } catch {
        this.frames = {};
      }
    }
    return this.frames!;
  }
}

/** Текущая рамка окна для сохранения; null — сейчас сохранять нечего. */
export function currentWindowFrame(window: BrowserWindow): SavedWindowFrame | null {
  if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) {
    return null;
  }
  const maximized = window.isMaximized();
  // Для развёрнутого окна храним обычную рамку, чтобы после «Свернуть в окно»
  // оно вернулось к прежнему размеру, а не к размеру всего экрана.
  const bounds = maximized ? window.getNormalBounds() : window.getBounds();
  return { ...bounds, maximized };
}

/**
 * Сохраняет рамку окна при изменении размера/положения (с паузой)
 * и при закрытии. `kind` — функция: окно просмотра может стать окном ответа.
 */
export function trackWindowFrame(window: BrowserWindow, store: WindowFrameStore, kind: () => RememberedWindowKind): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    const frame = currentWindowFrame(window);
    if (frame) {
      store.set(kind(), frame);
    }
  };
  const scheduleSave = () => {
    clearTimeout(timer);
    timer = setTimeout(save, saveDebounceMs);
  };
  for (const event of ["resize", "move", "maximize", "unmaximize"] as const) {
    window.on(event as "resize", scheduleSave);
  }
  window.on("close", save);
  window.on("closed", () => clearTimeout(timer));
}
