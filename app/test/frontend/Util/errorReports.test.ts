import { ErrorReportLimiter, kErrorReportDSN, kMaxReportsPerHour } from "../../../frontend/Util/errorReports";
import { expect, test } from "vitest";

const kMinute = 60 * 1000;

test("Отчёты не уходят на чужой домен jackdaw.app", () => {
  expect(kErrorReportDSN).not.toContain("jackdaw.app");
});

test("Повторяющаяся ошибка уходит раз в час, а не каждую минуту", () => {
  let limiter = new ErrorReportLimiter();
  let sent = 0;
  for (let minute = 0; minute < 120; minute++) {
    if (limiter.shouldSend("Error: timeout", minute * kMinute)) {
      sent++;
    }
  }
  expect(sent).toBe(2);
});

test("Разные ошибки ограничены общим числом в час", () => {
  let limiter = new ErrorReportLimiter();
  let sent = 0;
  for (let i = 0; i < 100; i++) {
    if (limiter.shouldSend("Error: " + i, i)) {
      sent++;
    }
  }
  expect(sent).toBe(kMaxReportsPerHour);
  expect(limiter.shouldSend("Error: new", 61 * kMinute)).toBe(true);
});
