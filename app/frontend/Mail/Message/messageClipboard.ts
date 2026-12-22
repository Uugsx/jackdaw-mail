import type { EMail } from "../../../logic/Mail/EMail";
import { appGlobal } from "../../../logic/app";
import { getDateTimeLocale, gt } from "../../../l10n/l10n";
import { formatRecipient } from "../../Contacts/PersonAutocomplete/recipientKeys";
import { emlFilename } from "./drag";

export interface MessageClipboardFields {
  subject: string | null | undefined;
  fromName: string | null | undefined;
  fromAddress: string | null | undefined;
  date: Date | null | undefined;
}

/** Текст письма для вставки в текст, как в Outlook: тема, от кого, дата */
export function messageClipboardText(fields: MessageClipboardFields, locale?: string): string {
  let lines = [fields.subject?.trim() || gt`(no subject)`];
  if (fields.fromAddress) {
    lines.push(gt`From: ${formatRecipient(fields.fromName, fields.fromAddress)}`);
  }
  if (fields.date && !isNaN(fields.date.getTime())) {
    lines.push(fields.date.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }));
  }
  return lines.join("\n");
}

function fieldsOf(message: EMail): MessageClipboardFields {
  return {
    subject: message.subject,
    fromName: message.from?.name,
    fromAddress: message.from?.emailAddress,
    date: message.sent ?? message.received,
  };
}

/**
 * Cmd/Ctrl+C в списке писем. Одно письмо: файл .eml (вставляется в Finder, Проводник, другое письмо)
 * и текст «тема, от кого, дата» для текстовых полей. Несколько писем: только текст, по письму на абзац.
 */
export async function copyMessagesToClipboard(messages: EMail[]): Promise<void> {
  if (!messages.length) {
    return;
  }
  let locale = getDateTimeLocale();
  let text = messages.map(message => messageClipboardText(fieldsOf(message), locale)).join("\n\n");
  let remoteApp = appGlobal.remoteApp;
  if (messages.length == 1 && remoteApp?.writeContentsAndTextToClipboard) {
    let message = messages[0];
    await message.loadMIME();
    if (message.mime?.length) {
      await remoteApp.writeContentsAndTextToClipboard(emlFilename(message.subject), message.mime, text);
      return;
    }
  }
  await (remoteApp?.writeTextToClipboard ? remoteApp.writeTextToClipboard(text) : navigator.clipboard.writeText(text));
}
