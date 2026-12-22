import { get } from "svelte/store";
import type { Person } from "../../../logic/Abstract/Person";
import { findOrCreatePersonUID } from "../../../logic/Abstract/PersonUID";
import { appGlobal } from "../../../logic/app";
import { gt } from "../../../l10n/l10n";
import { selectedAccount } from "../../Mail/Selected";
import { openComposer } from "../../Mail/open";
import { askConfirm } from "../../Shared/askConfirm";
import { showError } from "../../Util/error";
import { formatRecipient } from "../PersonAutocomplete/recipientKeys";
import { selectedPerson } from "./Selected";

/** Действия с контактом: общие для меню по правой кнопке и клавиш списка контактов */

/** Same as the "Write mail" button of a contact card: a new email to this person */
export function writeMailToPerson(person: Person): void {
  let account = get(selectedAccount) ?? appGlobal.emailAccounts.first;
  if (!account) {
    showError(new Error(gt`Please select a mail account first`));
    return;
  }
  let mail = account.newEMailFrom();
  mail.to.add(findOrCreatePersonUID(person.emailAddresses.first.value, person.name));
  openComposer(mail);
}

export async function copyPersonEmail(person: Person): Promise<void> {
  await navigator.clipboard.writeText(person.emailAddresses.first.value);
}

/** Cmd/Ctrl+C в списке: «Имя <адрес>», без адреса только имя */
export function personClipboardText(person: Person): string {
  let emailAddress = person.emailAddresses.first?.value;
  return emailAddress ? formatRecipient(person.name, emailAddress) : person.name ?? "";
}

export async function copyPersonClipboard(person: Person): Promise<void> {
  await navigator.clipboard.writeText(personClipboardText(person));
}

export async function deletePersonWithConfirm(person: Person): Promise<void> {
  let confirmed = await askConfirm({
    title: gt`Delete this contact?`,
    message: gt`${person.name} will be removed from your contacts.`,
    confirmLabel: gt`Delete contact`,
  });
  if (!confirmed) {
    return;
  }
  await person.deleteIt();
  if (get(selectedPerson) == person) {
    selectedPerson.set(null);
  }
}
