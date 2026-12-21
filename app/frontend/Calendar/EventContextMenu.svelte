<ContextMenu bind:this={menu}>
  <MenuItem
    onClick={() => openEvent(event, true)}
    label={$t`Open`}
    icon={OpenIcon}
    iconSize="16px" />
  <MenuItem
    onClick={copyEvent}
    label={$t`Copy`}
    icon={CopyIcon}
    iconSize="16px" />
  {#if canDelete}
    <MenuItem
      onClick={deleteEvent}
      label={$t`Delete event`}
      icon={TrashIcon}
      iconSize="16px" />
  {/if}
</ContextMenu>

<script lang="ts">
  import { RecurrenceCase, type Event } from "../../logic/Calendar/Event";
  import { openEvent } from "./open";
  import { selectedEvent } from "./selected";
  import ContextMenu from "../Shared/Menu/ContextMenu.svelte";
  import MenuItem from "../Shared/Menu/MenuItem.svelte";
  import { getDateTimeLocale, t } from "../../l10n/l10n";
  import OpenIcon from "lucide-svelte/icons/external-link";
  import CopyIcon from "lucide-svelte/icons/copy";
  import TrashIcon from "lucide-svelte/icons/trash-2";

  /** Right-click menu for one event in the month and day views. */
  export let event: Event;

  let menu: ContextMenu;

  export function onContextMenu(mouseEvent: MouseEvent) {
    menu.onContextMenu(mouseEvent);
  }

  /** Deleting a single occurrence of a series is only possible in the event dialog. */
  $: canDelete = !!$event.dbID && !$event.isIncomingMeeting && $event.recurrenceCase != RecurrenceCase.Instance;

  async function copyEvent() {
    const when = $event.startTime.toLocaleString(getDateTimeLocale(), { dateStyle: "medium", timeStyle: "short" });
    await navigator.clipboard.writeText(`${$event.title}\n${when}`);
  }

  async function deleteEvent() {
    await event.deleteIt();
    if ($selectedEvent == event) {
      $selectedEvent = null;
    }
  }
</script>
