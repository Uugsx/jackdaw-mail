import type { EMail } from "../../../logic/Mail/EMail";

/** То, что пользователь мог изменить в письме. Подпись не входит: её подставляет программа. */
export function composeSnapshot(mail: EMail): string {
  let body = parseBody(mail);
  removeAll(body, "footer");
  let people = [mail.to, mail.cc, mail.bcc].map(list =>
    list.contents.map(person => person.emailAddress));
  return JSON.stringify([
    mail.subject?.trim() ?? "",
    people,
    visibleAttachments(mail).map(attachment => attachment.filename),
    body.textContent?.replace(/\s+/g, "") ?? "",
    body.querySelectorAll("img").length,
  ]);
}

/** Спрашивать ли «Сохранить?» при закрытии окна письма.
 * @param savedSnapshot письмо на момент открытия черновика или последнего сохранения;
 *   null — письмо ещё ни разу не сохраняли */
export function shouldAskToSaveDraft(mail: EMail, savedSnapshot: string | null): boolean {
  if (savedSnapshot !== null) {
    return composeSnapshot(mail) != savedSnapshot;
  }
  if (visibleAttachments(mail).length) {
    return true;
  }
  if (!mail.composeSource && (!!mail.subject?.trim() || mail.to.hasItems)) {
    return true;
  }
  // Цитата, строка «X написал:» и подпись своим текстом не считаются
  let body = parseBody(mail);
  removeAll(body, "blockquote, .quote-header, footer");
  return !!body.querySelector("img") || !!body.textContent?.trim();
}

function visibleAttachments(mail: EMail) {
  return mail.attachments.contents.filter(attachment => !attachment.hidden);
}

function parseBody(mail: EMail): HTMLElement {
  return new DOMParser().parseFromString(mail.rawHTMLDangerous ?? "", "text/html").body;
}

function removeAll(body: HTMLElement, selector: string): void {
  for (let element of body.querySelectorAll(selector)) {
    element.remove();
  }
}
