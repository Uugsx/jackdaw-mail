// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import type { EMail } from "../../../logic/Mail/EMail";
import { composeSnapshot, shouldAskToSaveDraft } from "../../../frontend/Mail/Composer/composeCloseCheck";

function mail(html: string, over: any = {}): EMail {
  let list = (items: any[] = []) => ({ contents: items, hasItems: !!items.length });
  return {
    rawHTMLDangerous: html,
    subject: over.subject ?? "",
    to: list(over.to),
    cc: list(),
    bcc: list(),
    attachments: list(over.attachments),
    composeSource: over.composeSource ?? null,
  } as unknown as EMail;
}
const kReply = { composeSource: {}, subject: "Re: тест", to: [{ emailAddress: "a@example.com" }] };
const kQuote = "<blockquote>исходное письмо</blockquote>";

describe("вопрос про черновик при закрытии", () => {
  test("пустое новое письмо: не спрашивать", () => {
    expect(shouldAskToSaveDraft(mail("<p></p>"), null)).toBe(false);
  });
  test("ответ без своего текста, только цитата и подпись: не спрашивать", () => {
    expect(shouldAskToSaveDraft(mail(`<p></p><footer>Подпись</footer>${kQuote}`, kReply), null)).toBe(false);
  });
  test("свой текст в ответе: спрашивать", () => {
    expect(shouldAskToSaveDraft(mail(`<p>Да</p>${kQuote}`, kReply), null)).toBe(true);
  });
  test("только картинка: спрашивать", () => {
    expect(shouldAskToSaveDraft(mail(`<p><img src="data:,"></p>${kQuote}`, kReply), null)).toBe(true);
  });
  test("только вложение: спрашивать; скрытое не считается", () => {
    expect(shouldAskToSaveDraft(mail("", { attachments: [{ filename: "a.pdf" }] }), null)).toBe(true);
    expect(shouldAskToSaveDraft(mail("", { attachments: [{ filename: "a.png", hidden: true }] }), null)).toBe(false);
  });
  test("новое письмо с темой: спрашивать", () => {
    expect(shouldAskToSaveDraft(mail("", { subject: "Привет" }), null)).toBe(true);
  });
  test("сохранённый черновик без правок: не спрашивать, даже если сменилась подпись", () => {
    let saved = composeSnapshot(mail("<p>текст</p><footer>А</footer>"));
    expect(shouldAskToSaveDraft(mail("<p>текст</p><footer>Б</footer>"), saved)).toBe(false);
  });
  test("сохранённый черновик с правкой текста, темы или цитаты: спрашивать", () => {
    let saved = composeSnapshot(mail(`<p>текст</p>${kQuote}`, kReply));
    expect(shouldAskToSaveDraft(mail(`<p>текст ещё</p>${kQuote}`, kReply), saved)).toBe(true);
    expect(shouldAskToSaveDraft(mail(`<p>текст</p>${kQuote}`, { ...kReply, subject: "другая" }), saved)).toBe(true);
    expect(shouldAskToSaveDraft(mail(`<p>текст</p><blockquote>исходное</blockquote>`, kReply), saved)).toBe(true);
  });
  test("из сохранённого черновика стёрли весь текст: спрашивать", () => {
    let saved = composeSnapshot(mail("<p>текст</p>"));
    expect(shouldAskToSaveDraft(mail("<p></p>"), saved)).toBe(true);
  });
});
