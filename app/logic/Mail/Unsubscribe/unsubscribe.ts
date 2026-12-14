import type { EMail } from "../EMail";
import { SpecialFolder } from "../Folder";
import { readReceiptSender } from "../ReadReceipt/ReadReceipt";
import { PersonUID } from "../../Abstract/PersonUID";
import { appGlobal } from "../../app";
import { openExternalURL } from "../../util/os-integration";
import { chooseUnsubscribeMethod, looksSuspicious, readHeaders, type UnsubscribeMethod } from "./headers";

/** Свои письма, черновики и спам: в спаме отписка подтверждает спамеру живой адрес */
const kSkipFolders = [SpecialFolder.Sent, SpecialFolder.Drafts, SpecialFolder.Outbox, SpecialFolder.Spam];

/** Письма, по которым пользователь уже отписался в этом запуске */
const unsubscribed = new WeakSet<EMail>();

export function isUnsubscribed(email: EMail): boolean {
  return unsubscribed.has(email);
}

export function canOfferUnsubscribe(email: EMail): boolean {
  let folder = email.folder;
  return !!folder?.account && !email.outgoing && !email.isSpam && !kSkipFolders.includes(folder.specialFolder);
}

/**
 * Способ отписки или null, если кнопку не показываем.
 * Заголовки берутся из исходного MIME: у писем из базы он подгружается
 * с диска или с сервера (IMAP, EWS, OWA и остальные отдают письмо целиком).
 */
export async function getUnsubscribeMethod(email: EMail): Promise<UnsubscribeMethod | null> {
  if (!canOfferUnsubscribe(email)) {
    return null;
  }
  if (!email.mime) {
    await email.loadMIME();
  }
  if (!email.mime || !canOfferUnsubscribe(email)) {
    return null;
  }
  let headers = readHeaders(email.mime);
  return looksSuspicious(headers) ? null : chooseUnsubscribeMethod(headers);
}

/** Выполнить отписку. Вызывать только после подтверждения пользователя. */
export async function unsubscribe(email: EMail, method: UnsubscribeMethod): Promise<void> {
  if (method.kind == "oneClick") {
    await appGlobal.remoteApp.unsubscribeOneClick(method.url);
  } else if (method.kind == "mailto") {
    await sendUnsubscribeMail(email, method.address, method.subject, method.body);
  } else {
    await openExternalURL(method.url);
    return; // отписка происходит на странице: что там нажали, мы не знаем
  }
  unsubscribed.add(email);
}

/** С того ящика и адреса, куда пришла рассылка */
async function sendUnsubscribeMail(original: EMail, to: string, subject: string, body: string): Promise<void> {
  let account = original.folder.account;
  let mail = account.newEMailFrom();
  mail.from = readReceiptSender(original, account);
  mail.to.replaceAll([new PersonUID(to)]);
  mail.subject = subject || "unsubscribe"; // Do *not* localize: читает робот рассылки
  mail.text = body || "unsubscribe";
  mail.html = `<p>${mail.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`;
  await mail.compose.send();
}
