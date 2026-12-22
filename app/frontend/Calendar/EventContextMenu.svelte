<ContextMenu bind:this={menu}>
  <MenuItem
    onClick={() => openEvent(event, true)}
    label={$t`Open`}
    icon={OpenIcon}
    iconSize="16px" />
  <MenuItem
    onClick={() => copyEvent(event)}
    label={$t`Copy`}
    icon={CopyIcon}
    iconSize="16px" />
  {#if canDelete}
    <MenuItem
      onClick={() => deleteEvent(event)}
      label={$t`Delete event`}
      icon={TrashIcon}
      iconSize="16px" />
  {/if}
</ContextMenu>

<script lang="ts">
  import type { Event } from "../../logic/Calendar/Event";
  import { openEvent } from "./open";
  import { canDeleteEvent, copyEvent, deleteEvent } from "./eventActions";
  import ContextMenu from "../Shared/Menu/ContextMenu.svelte";
  import MenuItem from "../Shared/Menu/MenuItem.svelte";
  import { t } from "../../l10n/l10n";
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
  $: canDelete = !!$event && canDeleteEvent(event);
</script>
