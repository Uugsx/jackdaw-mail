<hbox flex class="persons-autocomplete"
  class:draggable-pills={!!dragField && !disabled}
  use:recipientDropField={disabled ? null : dragField}
  on:pointerdown={onPointerDown}
  on:dragstart={onNativeDragStart}
  on:keydown={onKeyDown}
  bind:this={fieldEl}>
  {#each $persons.each as person, index}
    {#if !isCollapsed || collapseAfter == null || index < collapseAfter}
      <PersonEntry {person}
        {onRemovePerson}
        selected={allSelected || person == selectedPerson}
        on:select={() => { allSelected = false; selectedPerson = person; }}
        bind:this={entryEls[index]}
        on:focusNext={onFocusNext}
        {disabled}
        >
        <slot name="person-pill-before-avatar" slot="before-avatar" {person} />
        <slot name="person-pill-after-name" slot="after-name" {person} />
        <slot name="person-popup-bottom" slot="person-popup-bottom" {person} />
        <slot name="person-popup-buttons" slot="person-popup-buttons" {person} />
        <slot name="person-context-menu" slot="context-menu" {person} />
      </PersonEntry>
    {/if}
  {/each}
  {#if collapseAfter != null && $persons.length > collapseAfter}
    <hbox class="recipient-collapse buttons">
      {#if isCollapsed}
        <Button
          iconSize="10px"
          label="+ {hiddenPersonCount}"
          tooltip={$t`Show ${hiddenPersonCount} more`}
          classes="font-small"
          onClick={() => isCollapsed = false}
          />
      {:else}
        <Button
          icon={ChevronUpIcon}
          label={$t`Collapse`}
          classes="small collapse font-small"
          iconOnly
          onClick={() => isCollapsed = true}
          />
      {/if}
    </hbox>
  {/if}
  {#if !disabled}
    <hbox flex class="input">
      <PersonAutocomplete
        {onAddPerson}
        skipPersons={$persons}
        searchFunction={searchFunction}
        {placeholder} {tabindex} {autofocus}
        bind:this={autocompleteEl}
        >
        <slot name="result-bottom-row" slot="result-bottom-row" let:person {person} />
      </PersonAutocomplete>
      <slot name="end" />
    </hbox>
  {/if}
</hbox>

<svelte:window
  on:keydown|capture={onWindowKeyDown}
  on:pointerdown|capture={onWindowFocusOrPointer}
  on:focusin|capture={onWindowFocusOrPointer} />

<script lang="ts">
  import type { Collection } from "svelte-collections";
  import type { PersonUID } from "../../../logic/Abstract/PersonUID";
  import PersonAutocomplete from "./PersonAutocomplete.svelte";
  import PersonEntry from "./PersonEntry.svelte";
  import Button from "../../Shared/Button.svelte";
  import ChevronUpIcon from "lucide-svelte/icons/chevron-up";
  import { t } from "../../../l10n/l10n";
  import { onMount, tick } from "svelte";
  import { formatRecipient, isEditableElement, isRecipientSelectAllKey, recipientClipboardAction, recipientKeyAction, recipientsClipboardText } from "./recipientKeys";
  import { onRecipientPointerDown, recipientDropField, type RecipientDragField } from "./recipientDrag";

  /**
   * The persons that the user selected.
   * in/out */
  export let persons: Collection<PersonUID>;
  export let placeholder: string = null;
  export let tabindex = null;
  export let autofocus = false;
  export let disabled = false;
  export let collapseAfter: number | null = null;
  export let searchFunction: (
    (searchText: string, skip: (person: PersonUID) => boolean) => Promise<PersonUID[]>
  ) | null = null;
  export let onAddPerson: (person: PersonUID) => void | Promise<void> = onAddPersonDefault;
  export let onRemovePerson: (person: PersonUID) => void | Promise<void> = onRemovePersonDefault;

  /** Пилюли можно перетаскивать мышью между полями одной группы (Кому/Копия/Скрытая копия) */
  export let dragField: RecipientDragField | null = null;

  let fieldEl: HTMLElement;
  function onPointerDown(event: PointerEvent) {
    if (dragField && !disabled) {
      onRecipientPointerDown(event, fieldEl);
    }
  }
  /** Иначе браузер начнёт своё перетаскивание картинки или текста пилюли */
  function onNativeDragStart(event: DragEvent) {
    if (dragField && (event.target as HTMLElement)?.closest?.("[data-recipient-pill]")) {
      event.preventDefault();
    }
  }

  // Выделение пилюли с клавиатуры: Delete/Backspace удаляют, стрелки двигают, Esc снимает
  let selectedPerson: PersonUID | null = null;
  let entryEls: PersonEntry[] = [];
  $: if (selectedPerson && !$persons.contains(selectedPerson)) {
    selectedPerson = null;
  }
  /** Cmd/Ctrl+A выделил всех адресатов поля: копирование, вырезание и Delete действуют на всех */
  let allSelected = false;
  $: if (!selectedPerson) {
    allSelected = false;
  }

  async function selectAt(index: number) {
    let person = persons.contents[index];
    if (!person) {
      return;
    }
    if (collapseAfter != null && index >= collapseAfter) {
      isCollapsed = false;
    }
    allSelected = false;
    selectedPerson = person;
    await tick();
    entryEls[index]?.focus();
  }

  function goToInput() {
    selectedPerson = null;
    autocompleteEl?.focus();
  }

  async function handleKey(event: KeyboardEvent, inInput: boolean) {
    if (disabled) {
      return;
    }
    // Cmd/Ctrl+C и Cmd/Ctrl+X у выделенной пилюли: «Имя <адрес>» в буфер, как в Outlook
    let clipboardAction = inInput ? null : recipientClipboardAction(event);
    if (clipboardAction && selectedPerson) {
      event.preventDefault();
      event.stopPropagation();
      await copySelectedPerson(clipboardAction == "cut");
      return;
    }
    let input = event.target as HTMLInputElement;
    let contents = persons.contents;
    // Cmd/Ctrl+A на пилюле или в пустом поле ввода выделяет всех адресатов, как в Outlook
    if (isRecipientSelectAllKey(event) && contents.length && (!inInput || !input.value)) {
      event.preventDefault();
      event.stopPropagation();
      await selectAt(contents.length - 1);
      allSelected = true;
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (allSelected && (event.key == "Delete" || event.key == "Backspace")) {
      event.preventDefault();
      event.stopPropagation();
      await removeAll();
      return;
    }
    if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
      return;
    }
    allSelected = false;
    let action = recipientKeyAction(event.key, {
      count: contents.length,
      selectedIndex: selectedPerson ? contents.indexOf(selectedPerson) : -1,
      inInput,
      inputEmpty: inInput && !input.value,
    });
    if (action.type == "none") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action.type == "select") {
      entryEls.forEach(entry => entry?.closePopup());
      await selectAt(action.index);
    } else if (action.type == "input") {
      entryEls.forEach(entry => entry?.closePopup());
      goToInput();
    } else if (action.type == "remove") {
      await removeAt(action.index, action.next);
    }
  }

  async function removeAt(index: number, next: number | null) {
    let person = persons.contents[index];
    if (!person) {
      return;
    }
    entryEls[index]?.closePopup();
    selectedPerson = null;
    await onRemovePerson(person);
    await tick();
    if (next == null) {
      goToInput();
    } else {
      await selectAt(next);
    }
  }

  async function removeAll() {
    let all = persons.contents.slice();
    entryEls.forEach(entry => entry?.closePopup());
    selectedPerson = null;
    for (let person of all) {
      await onRemovePerson(person);
    }
    await tick();
    goToInput();
  }

  /** Текст для буфера: выделенный адресат или все, если выделены все */
  function selectionClipboardText(): string {
    if (allSelected) {
      return recipientsClipboardText(persons.contents);
    }
    return formatRecipient(selectedPerson.name, selectedPerson.emailAddress);
  }

  async function removeSelection(person: PersonUID, all: boolean) {
    await (all ? removeAll() : removePerson(person));
  }

  async function removePerson(person: PersonUID) {
    let contents = persons.contents;
    let index = contents.indexOf(person);
    await removeAt(index, index < contents.length - 1 ? index : null);
  }

  /** Время копирования клавишей: событие copy из меню сразу после него не повторяем */
  let lastClipboardKeyAt = 0;
  const kClipboardEventDedupMs = 300;

  async function copySelectedPerson(cut: boolean) {
    let person = selectedPerson;
    if (!person) {
      return;
    }
    let all = allSelected;
    lastClipboardKeyAt = Date.now();
    await navigator.clipboard.writeText(selectionClipboardText());
    if (cut) {
      await removeSelection(person, all);
    }
  }

  /** «Копировать» и «Вырезать» из меню «Правка» приходят событием copy/cut, а не клавишей */
  function isClipboardForSelectedPill(): boolean {
    if (!selectedPerson || disabled || Date.now() - lastClipboardKeyAt < kClipboardEventDedupMs) {
      return false;
    }
    let active = document.activeElement as HTMLElement | null;
    if (isEditableElement(active) || document.getSelection()?.toString()) {
      return false;
    }
    let ownPill = !!active?.closest?.("[data-recipient-pill]") && !!fieldEl?.contains(active);
    return ownPill || !!active?.closest?.(".person-popup") || active == document.body;
  }

  /** Без выделенного текста Chromium считает «Копировать» недоступным, пока beforecopy не отменён */
  function onBeforeClipboard(event: Event) {
    if (isClipboardForSelectedPill()) {
      event.preventDefault();
    }
  }

  function onClipboardEvent(event: ClipboardEvent) {
    if (!event.clipboardData || !isClipboardForSelectedPill()) {
      return;
    }
    let person = selectedPerson;
    let all = allSelected;
    event.preventDefault();
    event.clipboardData.setData("text/plain", selectionClipboardText());
    if (event.type == "cut") {
      void removeSelection(person, all);
    }
  }

  onMount(() => {
    window.addEventListener("beforecopy", onBeforeClipboard);
    window.addEventListener("beforecut", onBeforeClipboard);
    window.addEventListener("copy", onClipboardEvent);
    window.addEventListener("cut", onClipboardEvent);
    return () => {
      window.removeEventListener("beforecopy", onBeforeClipboard);
      window.removeEventListener("beforecut", onBeforeClipboard);
      window.removeEventListener("copy", onClipboardEvent);
      window.removeEventListener("cut", onClipboardEvent);
    };
  });

  function onKeyDown(event: KeyboardEvent) {
    let target = event.target as HTMLElement;
    if (target?.closest?.("[data-recipient-pill]")) {
      void handleKey(event, false);
    } else if (target?.tagName == "INPUT" && !selectedPerson) {
      void handleKey(event, true);
    }
  }

  /** Фокус в открытой карточке (она вынесена в body) или нигде: клавиши — к выделенной пилюле, если это не поле правки */
  function onWindowKeyDown(event: KeyboardEvent) {
    let target = event.target as HTMLElement;
    if (!selectedPerson || !fieldEl || fieldEl.contains(target) || isEditableElement(target)) {
      return;
    }
    // После клика по кнопке карточки фокус уходит в body; выделение снимает любой клик вне пилюли и карточки
    if (target?.closest?.(".person-popup") || target == target?.ownerDocument?.body) {
      void handleKey(event, false);
    }
  }

  /** Клик или фокус вне пилюль этого поля и вне карточки снимает выделение */
  function onWindowFocusOrPointer(event: Event) {
    if (!selectedPerson) {
      return;
    }
    let target = event.target as HTMLElement;
    let ownPill = target?.closest?.("[data-recipient-pill]") && fieldEl?.contains(target);
    if (!ownPill && !target?.closest?.(".popup")) {
      selectedPerson = null;
    }
  }

  let isCollapsed = true;
  $: hiddenPersonCount = collapseAfter == null ? 0 : Math.max($persons.length - collapseAfter, 0);

  //$: console.log("persons", persons.contents);

  function onAddPersonDefault(person: PersonUID) {
    if (!person || persons.contains(person)) {
      return;
    }
    persons.add(person);
  }
  function onRemovePersonDefault(person: PersonUID) {
    if (!person) {
      return;
    }
    persons.remove(person);
  }
  let autocompleteEl: PersonAutocomplete;
  function onFocusNext() {
    autocompleteEl?.focus();
  }

  export async function commitPendingInput(): Promise<boolean> {
    return autocompleteEl?.commitPendingInput() ?? false;
  }

  export function focusInput() {
    autocompleteEl?.focus();
  }
</script>

<style>
  .persons-autocomplete {
    flex-wrap: wrap;
    border-bottom: 1px solid rgb(0, 0, 0, 7%);
    align-items: center;
    padding: 3px 4px;
  }
  .input {
    margin-inline-start: 4px;
  }
  .persons-autocomplete > :global(*) {
    margin: 3.5px 3px;
  }
  .draggable-pills :global([data-recipient-pill]) {
    cursor: grab;
  }
  .draggable-pills {
    border-radius: var(--border-radius);
    transition: background-color 120ms ease, box-shadow 120ms ease;
  }
  .draggable-pills:global(.recipient-drop-target) {
    background-color: color-mix(in srgb, var(--selected-bg, #2563eb) 12%, transparent);
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--selected-bg, #2563eb) 55%, transparent);
  }
  .persons-autocomplete :global(.recipient-dragging) {
    opacity: 0.35;
  }
  :global(.recipient-drag-ghost) {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 100000;
    pointer-events: none;
    opacity: 0.92;
    box-shadow: 0 6px 16px rgba(var(--shadow-color, 0, 0, 0), 0.25) !important;
  }
  :global(.recipient-drop-marker) {
    position: fixed;
    left: 0;
    top: 0;
    width: 2px;
    z-index: 100000;
    pointer-events: none;
    border-radius: 1px;
    background-color: var(--selected-bg, #2563eb);
  }
  :global(html.recipient-drag-active),
  :global(html.recipient-drag-active *) {
    cursor: grabbing !important;
    user-select: none !important;
  }
  :global(html.recipient-drag-active.recipient-drag-copy),
  :global(html.recipient-drag-active.recipient-drag-copy *) {
    cursor: copy !important;
  }
  .persons-autocomplete :global(input.autocomplete-input) {
    border: none;
  }
  .recipient-collapse {
    margin-inline-start: 4px;
  }
  .recipient-collapse :global(button) {
    min-height: 22px;
    padding: 0 8px;
    border: none;
    border-radius: 999px;
    font-size: 11px;
  }
  .recipient-collapse :global(button:not(:hover)) {
    background-color: color-mix(in srgb, var(--main-fg) 8%, transparent);
  }
</style>
