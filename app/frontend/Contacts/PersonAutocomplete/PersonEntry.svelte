<Clickable onClick={onPopupToggle}>
  <hbox class="person"
    class:selected={popupOpen || selected}
    class:no-pic={!$person.person?.picture}
    title={person.name + "\n" + person.emailAddress}
    data-recipient-pill
    tabindex="-1"
    bind:this={popupAnchor}>
    <slot name="before-avatar" />
    {#if $person.person?.picture}
      <PersonPicture person={$person.person} size={24} />
    {/if}
    <vbox flex class="right">
      <hbox flex class="name">{$person.name || $person.emailAddress}</hbox>
    </vbox>
    <slot name="after-name" />
  </hbox>
</Clickable>
<Popup bind:popupOpen {popupAnchor} placement="bottom-start" boundaryElSel=".mail-composer-window">
  <PersonPopup personUID={person}
    {onRemovePerson}
    startEditing={openedForName}
    on:close={onPopupClose}
    {disabled}
    >
    <slot name="person-popup-bottom" slot="bottom" personUID={person} />
    <slot name="person-popup-buttons" slot="buttons" personUID={person} />
  </PersonPopup>
</Popup>
<vbox class="context-menu" class:open>
  <slot name="context-menu" {person} />
</vbox>

<script lang="ts">
  import type { PersonUID } from "../../../logic/Abstract/PersonUID";
  import PersonPopup from "./PersonPopup.svelte";
  import PersonPicture from "../Person/PersonPicture.svelte";
  import Popup from "../../Shared/Popup.svelte";
  import Clickable from "../../Shared/Clickable.svelte";
  import { sleep } from "../../../logic/util/util";
  import { createEventDispatcher, onMount } from 'svelte';
  const dispatchEvent = createEventDispatcher<{ focusNext: void, select: void }>();

  export let person: PersonUID;
  export let disabled = false;
  export let onRemovePerson: (person: PersonUID) => void | Promise<void>;
  /** Пилюля выделена (кликом или стрелками): Delete и Backspace её удаляют */
  export let selected = false;

  // Popup
  let popupOpen = false;
  let popupAnchor: HTMLElement;

  onMount(checkPopup);
  async function checkPopup() {
    if (!person.nameIsUnknown) {
      return;
    }
    // The click that added the person is still bubbling up to the window,
    // where `Popup` would take it as a click outside and close us again.
    await sleep(0);
    openedForName = true;
    popupOpen = true;
  }

  /** Карточка открылась сама, чтобы спросить имя: сразу в режиме правки */
  let openedForName = false;

  function onPopupToggle(event: MouseEvent) {
    openedForName = false;
    popupOpen = !popupOpen;
    dispatchEvent("select");
  }

  /** Фокус на пилюлю, чтобы клавиши Delete/Backspace/стрелки шли к ней */
  export function focus() {
    popupAnchor?.focus();
  }

  export function closePopup() {
    popupOpen = false;
  }

  function onPopupClose() {
    popupOpen = false;
    dispatchEvent("focusNext");
  }
</script>

<style>
  .person {
    background-color: var(--main-bg);
    color: var(--main-fg);
    border-radius: 100px;
    box-shadow: -1px 0px 5px 0.5px rgb(0, 0, 0, 7%);
    align-items: center;
    padding-inline-end: 12px;
    height: 24px;
  }
  .person:not(.selected):hover {
    background-color: var(--hover-bg);
    color: var(--hover-fg);
  }
  .person:focus {
    outline: none;
  }
  .person.selected {
    background-color: var(--selected-bg);
    color: var(--selected-fg);
  }
  .person :global(.avatar) {
    margin: 0px;
    margin-inline-end: 6px;
  }
  .no-pic {
    padding-inline-start: 14px;
  }
  .name {
    align-items: center;
    white-space: nowrap;
  }

  .popup {
    z-index: 100;
  }
  .context-menu:not(.open) {
    display: none;
  }
</style>
