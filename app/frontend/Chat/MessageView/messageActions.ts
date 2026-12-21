import { Message } from "../../../logic/Abstract/Message";
import { ChatMessage } from "../../../logic/Chat/ChatMessage";
import { assert } from "../../../logic/util/util";
import { gt } from "../../../l10n/l10n";
import { replyingTo } from "../replyState";
import { askConfirm } from "../../Shared/askConfirm";

/** Actions on a chat message, shared by the hover bar and the right-click menu. */

export async function deleteMessage(message: Message): Promise<void> {
  await message.deleteMessage();
}

/** Протокол не умеет удалять у собеседников: говорим об этом и спрашиваем */
export async function deleteMessageForMyself(message: Message): Promise<void> {
  let confirmed = await askConfirm({
    title: gt`Delete this message only for yourself?`,
    message: gt`The other participants will still see it.`,
    confirmLabel: gt`Delete for myself`,
  });
  if (!confirmed) {
    return;
  }
  await message.deleteMessage();
}

export async function deleteMessageForOthers(message: Message): Promise<void> {
  assert(message instanceof ChatMessage, "Cannot get back emails");
  await message.deleteForOthers();
}

export async function editMessage(message: Message): Promise<void> {
  assert(message instanceof ChatMessage, "Cannot get back emails");
  message.to.draftMessage = await message.createEdit();
}

/** Ответ на сообщение чата: редактор показывает цитату, отправка добавит ссылку на него */
export function replyToMessage(message: Message): void {
  if (message instanceof ChatMessage) {
    replyingTo.set(message);
  }
}

export async function copyMessageText(message: Message): Promise<void> {
  await navigator.clipboard.writeText(message.text);
}
