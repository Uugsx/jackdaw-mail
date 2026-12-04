import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import type { BrowserWindow } from "electron";
import {
  normalizeWindowFrame, trackWindowFrame, windowCascadeStep, WindowFrameStore,
} from "../../../desktop/src/main/windowBounds";

const primary = { x: 0, y: 25, width: 1440, height: 875 };
const right = { x: 1440, y: 0, width: 1920, height: 1080 };
const defaults = { width: 920, height: 640, minWidth: 520, minHeight: 360 };

afterEach(() => {
  vi.useRealTimers();
});

test("без сохранённой рамки — размер по умолчанию, по центру", () => {
  expect(normalizeWindowFrame(undefined, [primary], primary, defaults))
    .toEqual({ width: 920, height: 640, maximized: false });
  expect(normalizeWindowFrame({ x: 1, y: 2, width: "x", height: 3 }, [primary], primary, defaults))
    .toEqual({ width: 920, height: 640, maximized: false });
});

test("сохранённая рамка на экране применяется как есть", () => {
  const saved = { x: 40, y: 60, width: 1300, height: 800 };
  expect(normalizeWindowFrame(saved, [primary], primary, defaults))
    .toEqual({ ...saved, maximized: false });
});

test("рамка на втором мониторе остаётся на нём", () => {
  const saved = { x: 1600, y: 100, width: 1500, height: 900, maximized: true };
  expect(normalizeWindowFrame(saved, [primary, right], primary, defaults))
    .toEqual({ x: 1600, y: 100, width: 1500, height: 900, maximized: true });
});

test("монитор отключён — сохранённый размер по центру основного экрана", () => {
  const saved = { x: 1600, y: 100, width: 1000, height: 700 };
  expect(normalizeWindowFrame(saved, [primary], primary, defaults))
    .toEqual({ x: 220, y: 113, width: 1000, height: 700, maximized: false });
});

test("рамка больше экрана ужимается, меньше минимума — растягивается", () => {
  expect(normalizeWindowFrame({ x: -50, y: 0, width: 3000, height: 2000 }, [primary], primary, defaults))
    .toEqual({ x: 0, y: 25, width: 1440, height: 875, maximized: false });
  expect(normalizeWindowFrame({ x: 100, y: 100, width: 100, height: 50 }, [primary], primary, defaults))
    .toEqual({ x: 100, y: 100, width: 520, height: 360, maximized: false });
});

test("частично ушедшее за край окно возвращается на экран целиком", () => {
  expect(normalizeWindowFrame({ x: 1200, y: 700, width: 900, height: 600 }, [primary], primary, defaults))
    .toEqual({ x: 540, y: 300, width: 900, height: 600, maximized: false });
});

test("второе одновременное окно сдвигается каскадом и не выходит за экран", () => {
  const saved = { x: 100, y: 100, width: 900, height: 600 };
  expect(normalizeWindowFrame(saved, [primary], primary, defaults, 1))
    .toEqual({ x: 100 + windowCascadeStep, y: 100 + windowCascadeStep, width: 900, height: 600, maximized: false });
  const nearEdge = { x: 500, y: 250, width: 900, height: 600 };
  const frame = normalizeWindowFrame(nearEdge, [primary], primary, defaults, 3);
  expect(frame.x! + frame.width).toBeLessThanOrEqual(primary.x + primary.width);
  expect(frame.y! + frame.height).toBeLessThanOrEqual(primary.y + primary.height);
  expect(frame.x).toBeGreaterThanOrEqual(primary.x);
  expect(frame.y).toBeGreaterThanOrEqual(primary.y);
});

function makeWindow(bounds: { x: number, y: number, width: number, height: number }) {
  const state = { bounds, maximized: false, fullScreen: false, minimized: false };
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isMinimized: () => state.minimized,
    isFullScreen: () => state.fullScreen,
    isMaximized: () => state.maximized,
    getBounds: () => state.maximized ? { x: 0, y: 25, width: 1440, height: 875 } : state.bounds,
    getNormalBounds: () => state.bounds,
  });
  return { window: window as unknown as BrowserWindow, emitter: window, state };
}

test("рамка сохраняется после паузы и при закрытии, полноэкранный режим не сохраняется", () => {
  vi.useFakeTimers();
  const dir = mkdtempSync(join(tmpdir(), "jd-frames-"));
  const filePath = join(dir, "window-frames.json");
  writeFileSync(filePath, JSON.stringify({ message: { x: 1, y: 2, width: 700, height: 500 } }));
  const store = new WindowFrameStore(filePath);
  const { emitter, window, state } = makeWindow({ x: 10, y: 40, width: 1000, height: 700 });
  let kind: "compose" | "message" = "compose";
  trackWindowFrame(window, store, () => kind);

  emitter.emit("resize");
  expect(store.get("compose")).toBeUndefined();
  vi.advanceTimersByTime(500);
  expect(store.get("compose")).toEqual({ x: 10, y: 40, width: 1000, height: 700, maximized: false });

  state.maximized = true;
  emitter.emit("maximize");
  vi.advanceTimersByTime(500);
  expect(store.get("compose")).toEqual({ x: 10, y: 40, width: 1000, height: 700, maximized: true });

  state.maximized = false;
  state.fullScreen = true;
  state.bounds = { x: 0, y: 0, width: 1440, height: 900 };
  emitter.emit("resize");
  emitter.emit("close");
  expect(store.get("compose")).toEqual({ x: 10, y: 40, width: 1000, height: 700, maximized: true });

  state.fullScreen = false;
  state.bounds = { x: 20, y: 50, width: 1200, height: 800 };
  kind = "message";
  emitter.emit("close");
  const reread = new WindowFrameStore(filePath);
  expect(reread.get("message")).toEqual({ x: 20, y: 50, width: 1200, height: 800, maximized: false });
  expect(reread.get("compose")).toEqual({ x: 10, y: 40, width: 1000, height: 700, maximized: true });
  expect(JSON.parse(readFileSync(filePath, "utf8")).message.width).toBe(1200);
});

test("испорченный файл рамок не ломает открытие окна", () => {
  const dir = mkdtempSync(join(tmpdir(), "jd-frames-"));
  const filePath = join(dir, "window-frames.json");
  writeFileSync(filePath, "{not json");
  expect(new WindowFrameStore(filePath).get("compose")).toBeUndefined();
});
