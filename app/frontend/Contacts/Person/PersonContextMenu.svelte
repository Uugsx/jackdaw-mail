<ContextMenu bind:this={menu}>
  {#if person}
    <MenuItem
      onClick={openPerson}
      label={$t`Open`}
      icon={OpenIcon}
      iconSize="16px" />
    <MenuItem
      onClick={writeMail}
      label={$t`Write mail`}
      icon={MailIcon}
      iconSize="16px"
      disabled={!hasEmail} />
    <MenuItem
      onClick={copyEmail}
      label={$t`Copy email address`}
      icon={CopyIcon}
      iconSize="16px"
      disabled={!hasEmail} />
    <MenuItem
      onClick={deletePerson}
      label={$t`Delete contact`}
      icon={TrashIcon}
      iconSize="16px" />
  {/if}
</ContextMenu>

<script lang="ts">
  import { Person } from "../../../logic/Abstract/Person";
  import { findOrCreatePersonUID } from "../../../logic/Abstract/PersonUID";
  import { appGlobal } from "../../../logic/app";
  import { get } from "svelte/store";
  import { selectedPerson } from "./Selected";
  import { goTo } from "../../AppsBar/selectedApp";
  import { selectedAccount } from "../../Mail/Selected";
  import { openComposer } from "../../Mail/open";
  import { askConfirm } from "../../Shared/askConfirm";
  import { showError } from "../../Util/error";
  import { URLPart } from "../../Util/util";
  import ContextMenu from "../../Shared/Menu/ContextMenu.svelte";
  import MenuItem from "../../Shared/Menu/MenuItem.svelte";
  import { t, gt } from "../../../l10n/l10n";
  import OpenIcon from "lucide-svelte/icons/external-link";
  import MailIcon from "lucide-svelte/icons/mail";
  import CopyIcon from "lucide-svelte/icons/copy";
  import TrashIcon from "lucide-svelte/icons/trash-2";

  /** Right-click menu for one row of the contacts list. */
  let menu: ContextMenu;
  let person: Person | null = null;

  $: hasEmail = !!person?.emailAddresses.hasItems;

  export function open(mouseEvent: MouseEvent, target: Person) {
    person = target;
    menu.onContextMenu(mouseEvent);
  }

  function openPerson() {
    $selectedPerson = person;
    if (appGlobal.isMobile) {
      goTo(URLPart`/contacts/person/${person.id}/edit`, { person });
    }
  }

  /** Same as the "Write mail" button of a contact card: a new email to this person */
  function writeMail() {
    let account = get(selectedAccount) ?? appGlobal.emailAccounts.first;
    if (!account) {
      showError(new Error(gt`Please select a mail account first`));
      return;
    }
    let mail = account.newEMailFrom();
    mail.to.add(findOrCreatePersonUID(person.emailAddresses.first.value, person.name));
    openComposer(mail);
  }

  async function copyEmail() {
    await navigator.clipboard.writeText(person.emailAddresses.first.value);
  }

  async function deletePerson() {
    let confirmed = await askConfirm({
      title: gt`Delete this contact?`,
      message: gt`${person.name} will be removed from your contacts.`,
      confirmLabel: gt`Delete contact`,
    });
    if (!confirmed) {
      return;
    }
    await person.deleteIt();
    if ($selectedPerson == person) {
      $selectedPerson = null;
    }
  }
</script>
