import { beforeEach, describe, expect, test } from "vitest";
import { finishTour, initTours, nextTour, replayTours } from "../../../logic/Tour/tour";

let store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
} as Storage;

describe("Тур первого запуска", () => {
  beforeEach(() => store.clear());

  test("чистая установка: после настройки учётной записи, потом Pro один раз", () => {
    initTours(false, false);
    expect(nextTour(false, false)).toBeNull();
    expect(nextTour(true, false)).toBe("free");
    finishTour("free");
    expect(nextTour(true, false)).toBeNull();
    expect(nextTour(true, true)).toBe("pro");
    finishTour("pro");
    expect(nextTour(true, true)).toBeNull();
  });

  test("обновление у существующего пользователя ничего не показывает", () => {
    initTours(true, true);
    expect(nextTour(true, true)).toBeNull();
  });

  test("существующий бесплатный пользователь увидит тур Pro после покупки", () => {
    initTours(true, false);
    expect(nextTour(true, false)).toBeNull();
    initTours(true, true);
    expect(nextTour(true, true)).toBe("pro");
  });

  test("повтор из настроек", () => {
    initTours(true, true);
    replayTours();
    expect(nextTour(true, true)).toBe("free");
    finishTour("free");
    expect(nextTour(true, true)).toBe("pro");
  });
});
