import { expect, test } from "vitest";
import { kFocusRequestMaxAgeMS, shouldRaiseWindow } from "../../../desktop/backend/windowFocus";

const kNow = 1_000_000;

test("свежий клик по неактивному окну выводит его вперёд", () => {
  expect(shouldRaiseWindow(kNow - 50, false, kNow)).toBe(true);
  expect(shouldRaiseWindow(kNow - kFocusRequestMaxAgeMS, false, kNow)).toBe(true);
});

test("запоздавший клик не забирает фокус у другой программы", () => {
  expect(shouldRaiseWindow(kNow - kFocusRequestMaxAgeMS - 1, false, kNow)).toBe(false);
  expect(shouldRaiseWindow(kNow - 10_000, false, kNow)).toBe(false);
});

test("окно уже активно: поднимать нечего", () => {
  expect(shouldRaiseWindow(kNow, true, kNow)).toBe(false);
});

test("явная просьба без времени клика выполняется всегда", () => {
  expect(shouldRaiseWindow(undefined, false, kNow)).toBe(true);
  expect(shouldRaiseWindow(undefined, true, kNow)).toBe(true);
});
