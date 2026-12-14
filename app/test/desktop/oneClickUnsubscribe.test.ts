import { describe, expect, test } from "vitest";
import { checkUnsubscribeURL, isInternalAddress, unsubscribeOneClick } from "../../../desktop/backend/oneClickUnsubscribe";

describe("запрет внутренних адресов", () => {
  test("локальные и внутренние адреса", () => {
    for (let ip of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1",
        "0.0.0.0", "::1", "::", "fe80::1", "fd00::1", "::ffff:192.168.0.1", "::ffff:7f00:1", "not-an-ip"]) {
      expect(isInternalAddress(ip), ip).toBe(true);
    }
    for (let ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) {
      expect(isInternalAddress(ip), ip).toBe(false);
    }
  });
  test("ссылки", () => {
    for (let link of ["http://example.com/u", "https://localhost/u", "https://127.1/u", "https://[::1]/u",
        "https://[::ffff:127.0.0.1]/u", "https://router/u", "https://printer.local/u", "https://jira.internal./u",
        "https://user@example.com/u"]) {
      expect(() => checkUnsubscribeURL(link), link).toThrow();
    }
    expect(checkUnsubscribeURL("https://example.com/u?id=1").hostname).toBe("example.com");
  });
  test("запрос на внутренний адрес не уходит", async () => {
    await expect(unsubscribeOneClick("https://192.168.0.1/u")).rejects.toThrow();
  });
});
