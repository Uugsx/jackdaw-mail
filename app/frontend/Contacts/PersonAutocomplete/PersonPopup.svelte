<vbox class="person-popup">
  <hbox class="header">
    <vbox class="picture">
      <PersonPicture {person} size={40} placeholder="initials" />
    </vbox>
    {#if isEditing}
      <vbox class="identity editing" flex>
        <input class="name font-normal" type="text"
          bind:value={personUID.name}
          bind:this={nameInputEl}
          on:input={() => personUID.nameIsUnknown = false}
          on:keydown={(event) => onKeyEnter(event, onClose)}
          placeholder={$t`Enter a name for the person`} />
        <hbox class="email-row">
          <input class="email font-normal" type="email"
            bind:value={personUID.emailAddress}
            on:keydown={(event) => onKeyEnter(event, onClose)}
            placeholder={$t`Email address to be used here`} />
        </hbox>
      </vbox>
      <vbox class="header-buttons">
        <Button plain iconOnly iconSize="16px"
          label={$t`Save`}
          icon={CheckIcon}
          classes="icon-button"
          onClick={onClose}
          />
      </vbox>
    {:else}
      <vbox class="identity" flex>
        <value class="name">{$personUID.name || $personUID.emailAddress}</value>
        {#if $personUID.name && $personUID.name != $personUID.emailAddress}
          <value class="email font-small">{$personUID.emailAddress}</value>
        {/if}
      </vbox>
      <hbox class="header-buttons">
        <Button plain iconOnly iconSize="16px"
          label={$t`Copy email address`}
          icon={CopyIcon}
          classes="icon-button"
          onClick={copyEmailAddress}
          />
        {#if !disabled}
          <Button plain iconOnly iconSize="16px"
            label={$t`Edit name and email address`}
            icon={EditIcon}
            classes="icon-button"
            onClick={() => isEditing = true}
            />
        {/if}
      </hbox>
    {/if}
  </hbox>
  {#if $personUID.nameIsUnknown && nameInputEl == document.activeElement}
    <hbox class="helptext font-small">{$t`Add the name of the person, and press ENTER`}</hbox>
  {/if}
  {#if !disabled}
    {#if person?.emailAddresses.hasItems}
      <vbox class="other-email-addresses">
        {#each person.emailAddresses.each as altContactEntry}
          {#if contactEntry != altContactEntry}
            <Clickable onClick={() => useOtherEmailAddress(altContactEntry.value)}>
              <hbox class="other-email-address font-small">
                <MailIcon size={12} />
                {altContactEntry.value}
              </hbox>
            </Clickable>
          {/if}
        {/each}
      </vbox>
    {/if}
    <slot name="bottom" {personUID} />
    <vbox class="actions">
      <Button plain
        icon={ContactEditIcon}
        label={$t`Edit contact`}
        onClick={onEditPerson}
        />
      <slot name="buttons" {personUID} />
      <Button plain
        icon={RemoveIcon}
        label={$t`Remove`}
        classes="remove"
        onClick={() => onRemovePerson(personUID)}
        />
    </vbox>
  {/if}
</vbox>

<script lang="ts">
  import { kDummyPerson, PersonUID } from "../../../logic/Abstract/PersonUID";
  import type { ContactEntry, Person } from "../../../logic/Abstract/Person";
  import { openPersonFromOtherApp } from "../open";
  import { appGlobal } from "../../../logic/app";
  import PersonPicture from "../Person/PersonPicture.svelte";
  import Button from "../../Shared/Button.svelte";
  import Clickable from "../../Shared/Clickable.svelte";
  import EditIcon from "lucide-svelte/icons/pencil";
  import CheckIcon from "lucide-svelte/icons/check";
  import CopyIcon from "lucide-svelte/icons/copy";
  import MailIcon from "lucide-svelte/icons/mail";
  import ContactEditIcon from "lucide-svelte/icons/user-pen";
  import RemoveIcon from "lucide-svelte/icons/trash-2";
  import { createIsSame, onKeyEnter } from "../../Util/util";
  import { backgroundError } from "../../Util/error";
  import { t } from "../../../l10n/l10n";
  import { createEventDispatcher, onMount } from 'svelte';
  const dispatch = createEventDispatcher<{ close: void }>();

  export let personUID: PersonUID;
  export let disabled = false;
  export let onRemovePerson: (person: PersonUID) => void | Promise<void>;
  /** Сразу в режиме правки: адресат только что добавлен, и имя мы угадали из адреса */
  export let startEditing = false;

  let person: Person;
  let contactEntry: ContactEntry;
  let isEditing = false;
  let nameInputEl: HTMLInputElement;

  onMount(() => {
    if (nameInputEl) {
      nameInputEl.select();
    }
  });
  $: nameInputEl?.focus();

  $: onLoad(personUID);
  const isSamePerson = createIsSame<PersonUID>();
  function onLoad(personUID: PersonUID) {
    if (isSamePerson(personUID)) {
      return;
    }
    personUID ??= new PersonUID();
    personUID.emailAddress ??= kDummyPerson.emailAddress;
    person = personUID.createPerson(appGlobal.collectedAddressbook);
    contactEntry = person.emailAddresses.find(c => c.value == personUID.emailAddress);
    // Обычно карточка только показывает имя и адрес; править — кнопкой с карандашом
    isEditing = startEditing && (!person.addressbook || person.addressbook == appGlobal.collectedAddressbook) && !disabled;
  }

  function onClose() {
    onSave()
      .catch(backgroundError);
    dispatch("close");
  }
  async function onSave() {
    person ??= personUID.createPerson(appGlobal.personalAddressbook);
    person.name = personUID.name;
    contactEntry.value = personUID.emailAddress;
    if (!person.addressbook) {
      person.addressbook = appGlobal.personalAddressbook;
      person.addressbook.persons.add(person);
    }
    await person.save();
  }
  function onEditPerson() {
    onClose();
    openPersonFromOtherApp(personUID.createPerson(appGlobal.personalAddressbook));
  }

  async function copyEmailAddress() {
    let emailAddress = personUID.emailAddress?.trim();
    if (emailAddress) {
      await navigator.clipboard.writeText(emailAddress);
    }
  }

  function useOtherEmailAddress(emailAddress: string) {
    personUID.emailAddress = emailAddress;
    contactEntry = person.emailAddresses.find(c => c.value == personUID.emailAddress);
  }
</script>

<style>
  .person-popup {
    min-width: 260px;
    max-width: 340px;
    /* Сама всплывающая панель полупрозрачная: без своего фона сквозь карточку видна лента */
    background-color: var(--main-bg);
    color: var(--main-fg);
  }
  /* В «Журнале» и «Карандаше» — их «лист»: панель вынесена в body, их правила для .popup сюда не доходят */
  :global(:root[data-style="ledger"]) .person-popup,
  :global(:root[data-style="pencil"]) .person-popup {
    background-color: var(--ledger-surface, var(--main-bg));
    color: var(--ledger-ink, var(--main-fg));
  }
  .header {
    align-items: center;
    gap: 12px;
    padding: 12px 8px 12px 12px;
  }
  .picture {
    flex: 0 0 auto;
  }
  .identity {
    min-width: 0;
    gap: 2px;
  }
  .identity .name {
    font-size: 15px;
    font-weight: 600;
    line-height: 20px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .identity .email {
    opacity: 0.7;
    line-height: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .identity.editing {
    gap: 4px;
  }
  .identity.editing input {
    min-width: 12em;
    padding: 4px 8px;
    border: 1px solid var(--border);
    border-radius: var(--border-radius);
    background-color: var(--main-bg);
    color: var(--main-fg);
  }
  .identity.editing input:focus {
    outline: 2px solid color-mix(in srgb, var(--selected-bg) 45%, transparent);
    outline-offset: 0;
  }
  .email-row {
    align-items: center;
    min-width: 0;
  }
  .email-row input {
    flex: 1 1 auto;
    min-width: 0;
  }
  .header-buttons {
    flex: 0 0 auto;
    align-self: flex-start;
    gap: 2px;
  }
  .header-buttons :global(.icon-button) {
    padding: 6px;
    border-radius: var(--border-radius);
    opacity: 0.75;
  }
  .header-buttons :global(.icon-button:hover) {
    opacity: 1;
  }
  .helptext {
    max-width: 18em;
    margin: -4px 12px 8px 64px;
    opacity: 50%;
  }
  .other-email-addresses {
    gap: 4px;
    margin: -4px 12px 12px 64px;
  }
  .other-email-address {
    align-items: center;
    opacity: 0.7;
    cursor: pointer;
  }
  .other-email-address:hover {
    opacity: 1;
  }
  .other-email-address :global(svg) {
    margin-inline-end: 6px;
  }
  .actions {
    padding: 4px;
    border-top: 1px solid var(--border);
  }
  .actions > :global(button) {
    justify-content: flex-start;
    width: 100%;
    min-height: 32px;
    padding: 4px 8px;
    border: none;
    border-radius: var(--border-radius);
    text-align: start;
  }
  .actions > :global(button .icon) {
    opacity: 0.7;
  }
  .actions > :global(button.remove) {
    color: var(--danger-fg);
  }
  .actions > :global(button.remove .icon) {
    opacity: 1;
  }
</style>
