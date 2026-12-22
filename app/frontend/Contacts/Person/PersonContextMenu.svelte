<ContextMenu bind:this={menu}>
  {#if person}
    <MenuItem
      onClick={openPerson}
      label={$t`Open`}
      icon={OpenIcon}
      iconSize="16px" />
    <MenuItem
      onClick={() => writeMailToPerson(person)}
      label={$t`Write mail`}
      icon={MailIcon}
      iconSize="16px"
      disabled={!hasEmail} />
    <MenuItem
      onClick={() => copyPersonEmail(person)}
      label={$t`Copy email address`}
      icon={CopyIcon}
      iconSize="16px"
      disabled={!hasEmail} />
    <MenuItem
      onClick={() => deletePersonWithConfirm(person)}
      label={$t`Delete contact`}
      icon={TrashIcon}
      iconSize="16px" />
  {/if}
</ContextMenu>

<script lang="ts">
  import { Person } from "../../../logic/Abstract/Person";
  import { appGlobal } from "../../../logic/app";
  import { selectedPerson } from "./Selected";
  import { goTo } from "../../AppsBar/selectedApp";
  import { URLPart } from "../../Util/util";
  import ContextMenu from "../../Shared/Menu/ContextMenu.svelte";
  import MenuItem from "../../Shared/Menu/MenuItem.svelte";
  import { t } from "../../../l10n/l10n";
  import { copyPersonEmail, deletePersonWithConfirm, writeMailToPerson } from "./personActions";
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
</script>
