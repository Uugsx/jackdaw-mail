// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { flushSync, mount, tick, unmount } from "svelte";
import { writable } from "svelte/store";

let MessageDisplayHost: any;
let mounted: ReturnType<typeof mount> | null = null;

beforeAll(async () => {
  let storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  MessageDisplayHost = (await import("./MessageBodyHost.svelte")).default;
}, 120_000);

afterEach(() => {
  if (mounted) {
    unmount(mounted);
    mounted = null;
  }
  document.body.replaceChildren();
});

/** Письмо с контрактом store, как у Observable; загрузка завершается по `finish()` */
function slowMessage(name: string) {
  let subscribers = new Set<(value: any) => void>();
  let finish: () => void;
  let fail: (ex: Error) => void;
  let loading = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  let message: any = {
    name,
    loadedBody: false,
    text: name,
    html: `<html><head></head><body>${name}</body></html>`,
    folder: null,
    notify() {
      for (let callback of [...subscribers]) {
        callback(message);
      }
    },
    subscribe(callback: (value: any) => void) {
      subscribers.add(callback);
      callback(message);
      return () => subscribers.delete(callback);
    },
    loadBody: vi.fn(async () => {
      await loading;
      message.loadedBody = true;
      message.notify();
    }),
    finish: () => finish(),
    fail: (ex: Error) => fail(ex),
  };
  return message;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    await tick();
  }
}

function start(first: any) {
  let current = writable(first);
  let target = document.createElement("div");
  document.body.append(target);
  mounted = mount(MessageDisplayHost, { target, props: { current } });
  flushSync();
  return { current, target };
}

function isShown(target: HTMLElement): boolean {
  return !!target.querySelector(".html-display, .plaintext");
}

describe("Переключение писем во время загрузки", () => {
  test("второе письмо загружается, хотя первое ещё грузилось", async () => {
    let first = slowMessage("Первое");
    let second = slowMessage("Второе");
    let { current, target } = start(first);
    await settle();

    current.set(second);
    await settle();
    first.finish();
    await settle();
    expect(second.loadBody).toHaveBeenCalled();
    expect(target.querySelector(".body-loading")).not.toBeNull();

    second.finish();
    await settle();
    expect(target.querySelector(".body-loading")).toBeNull();
    expect(isShown(target)).toBe(true);
  });

  test("ошибка первого письма не остаётся у второго", async () => {
    let first = slowMessage("Первое");
    let second = slowMessage("Второе");
    let { current, target } = start(first);
    await settle();
    first.fail(new Error("socket hang up"));
    await settle();
    expect(target.querySelector(".notice")).not.toBeNull();

    current.set(second);
    await settle();
    expect(second.loadBody).toHaveBeenCalled();
    expect(target.querySelector(".notice")).toBeNull();
    second.finish();
    await settle();
    expect(isShown(target)).toBe(true);
  });

  test("тело сбросилось, пока письмо открыто: загружается снова, а не остаётся пустым", async () => {
    let message = slowMessage("Письмо");
    let { target } = start(message);
    message.finish();
    await settle();
    let calls = message.loadBody.mock.calls.length;
    message.loadedBody = false;
    message.notify();
    await settle();
    expect(message.loadBody.mock.calls.length).toBeGreaterThan(calls);
    expect(isShown(target)).toBe(true);
  });

  test("загрузка завершилась без тела: ошибка с повтором, а не пустая область", async () => {
    let message = slowMessage("Письмо");
    message.loadBody = vi.fn(async () => undefined);
    let { target } = start(message);
    await settle();
    expect(target.querySelector(".notice")).not.toBeNull();
  });
});
