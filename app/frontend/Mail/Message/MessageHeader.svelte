<vbox class="message-header"
  class:outgoing={$message.outgoing}
  on:swipeleft={onPreviousMessage}
  on:swiperight={onNextMessage}
  >
  <hbox class="subject-line">
    <value class="subject" title={$message.subject}>{$message.subject}</value>
    <hbox flex />
    <hbox class="subject-tools">
      {#key $message.dbID ?? $message.messageID}
        <RelatedMessages message={$message} />
      {/key}
      {#if showFolderLabel}
        <hbox class="folder-label font-small" title={$t`In folder: ${folderTitle}`}>
          <FolderIcon size="12px" aria-hidden="true" />
          <span class="folder-label-text">{folderName}</span>
        </hbox>
      {/if}
      <value class="date font-small">
        {getDateTimeString($message.sent)}
      </value>
      {#if !$appGlobal.isSmall}
        <MessageZoomControls />
        <MessageBackgroundSwitcher />
        <vbox class="display-mode">
          <DisplayModeSwitcher {message} />
        </vbox>
      {/if}
    </hbox>
  </hbox>
  <ShowReplyBanner {message} />
  {#if !readOnly}
    <CollisionBadge {message} />
    <ReadReceiptBanner {message} />
  {/if}
  <VotingBanner {message} {readOnly} />
  <hbox class="message-meta">
    {#if $message.contact instanceof Person && $message.contact.picture}
      <PersonPicture person={$message.contact} size={avatarSize} />
    {/if}
    <vbox class="message-details" flex>
      <hbox class="identity-row">
        <hbox class="sender">
          {#if $message.outgoing && !$message.folder?.account?.isDependentAccount}
            <value class="sender-name">
              {$t`me *=> myself as sender of the email`}
              {#if $message.from.emailAddress}
                <span class="sender-email">&lt;{$message.from.emailAddress}&gt;</span>
              {/if}
            </value>
          {:else if $message.sender}
            <!-- «Отправить от имени»: как Outlook, «Помощник от имени Руководителя» -->
            <hbox class="on-behalf">
              <Recipient recipient={$message.sender} showFullEmail={false} />
              <span class="on-behalf-label font-small">{$t`on behalf of *=> Sender on behalf of mailbox owner`}</span>
              <Recipient recipient={$message.from} showFullEmail={true} />
            </hbox>
          {:else}
            <Recipient recipient={$message.from} showFullEmail={true} />
          {/if}
          <EncryptionButtons {message} bind:isExpanded={isEncryptionExpanded} />
          {#if !readOnly}
            <UnsubscribeButton {message} />
          {/if}
        </hbox>
        <hbox flex class="identity-spacer" />
        <hbox class="message-actions">
          {#if !readOnly}
            <MessageToolbar {message} {onReply} {onReplyAll} />
          {/if}
          {#if !readOnly && $tags.hasItems}
            <hbox class="tags">
              <TagSelector tags={$tags} object={message} canAdd={false}>
                <RoundButton
                  slot="tag-button"
                  let:tag
                  label={$t`Remove`}
                  onClick={() => onTagRemove(tag)}
                  icon={RemoveIcon}
                  classes="small remove"
                  iconSize="12px"
                  padding="0px"
                  border={false}
                  />
              </TagSelector>
            </hbox>
          {/if}
        </hbox>
      </hbox>
      <vbox class="recipients">
        {#if $message.to.hasItems}
          <hbox class="to font-small">
            <hbox class="label">{$t`to`}</hbox>
            <RecipientsList recipients={$message.to} />
          </hbox>
        {/if}
        {#if $message.cc.hasItems}
          <hbox class="cc font-small">
            <hbox class="label">{$t`cc`}</hbox>
            <RecipientsList recipients={$message.cc} />
          </hbox>
        {/if}
        {#if $message.bcc.hasItems}
          <hbox class="bcc font-small">
            <hbox class="label">{$t`bcc`}</hbox>
            <RecipientsList recipients={$message.bcc} />
          </hbox>
        {/if}
      </vbox>
      {#if isEncryptionExpanded}
        <EncryptionDetails {message} bind:isExpanded={isEncryptionExpanded} />
      {/if}
    </vbox>
  </hbox>
  {#if message.to.isEmpty || message.from.emailAddress == kDummyPerson.emailAddress}
  <!-- После загрузки тела (например, повтором в MessageBody) шапка тоже пробует снова -->
  {#key `${headerLoadAttempt}:${$message.loadedBody}`}
  {#await message.loadForDisplay()}
    <!-- Subject etc. are loaded by search,
      and body is loaded by MessageBody calling message.loadBody(),
      but not to/from etc. -->
  {:catch ex}
    <!-- Пока тело не загрузилось, ту же ошибку связи уже показывает MessageBody -->
    {#if $message.loadedBody}
      <ErrorMessageInline {ex} onRetry={() => headerLoadAttempt++} />
    {/if}
  {/await}
  {/key}
{/if}
</vbox>

<script lang="ts">
  import type { EMail } from "../../../logic/Mail/EMail";
  import { PersonUID, kDummyPerson } from "../../../logic/Abstract/PersonUID";
  import { Person } from "../../../logic/Abstract/Person";
  import type { PersonOrGroup } from "../../Contacts/Person/PersonOrGroup";
  import { selectedPerson } from "../../Contacts/Person/Selected";
  import { neighbourMessage } from "../Selected";
  import type { Tag } from "../../../logic/Abstract/Tag";
  import { appGlobal } from "../../../logic/app";
  import MessageToolbar from "./MessageToolbar.svelte";
  import FolderIcon from "lucide-svelte/icons/folder";
  import { mailFolderName, mailFolderTitle } from "../mailFolderLabel";
  import { mailSearchResultsShown } from "../Search/searchProgress";
  import RelatedMessages from "./RelatedMessages.svelte";
  import RecipientsList from "./RecipientsList.svelte";
  import Recipient from "./Recipient.svelte";
  import PersonPicture from "../../Contacts/Person/PersonPicture.svelte";
  import DisplayModeSwitcher from "./DisplayModeSwitcher.svelte";
  import MessageZoomControls from "./MessageZoomControls.svelte";
  import MessageBackgroundSwitcher from "./MessageBackgroundSwitcher.svelte";
  import TagSelector from "../../Shared/Tag/TagSelector.svelte";
  import EncryptionButtons from "./EncryptionButtons.svelte";
  import EncryptionDetails from "./EncryptionDetails.svelte";
  import ErrorMessageInline from "../../Shared/ErrorMessageInline.svelte";
  import ShowReplyBanner from "./ShowReplyBanner.svelte";
  import ReadReceiptBanner from "./ReadReceiptBanner.svelte";
  import UnsubscribeButton from "./UnsubscribeButton.svelte";
  import VotingBanner from "../Voting/VotingBanner.svelte";
  import CollisionBadge from "../Collision/CollisionBadge.svelte";
  import { beginCollisionActivity } from "../Collision/collisionPresence";
  import RoundButton from "../../Shared/RoundButton.svelte";
  import RemoveIcon from "lucide-svelte/icons/x";
  import { getLocalStorage } from "../../Util/LocalStorage";
  import { catchErrors, backgroundError } from "../../Util/error";
  import { getDateTimeString } from "../../Util/date";
  import { t } from "../../../l10n/l10n";
  import { normalizeUIDensity, uiDensitySetting } from "../../Settings/Global/uiDensity";
  import { onDestroy } from "svelte";

  export let message: EMail;
  export let readOnly = false;
  export let onReply: (() => void | Promise<void>) | null = null;
  export let onReplyAll: (() => void | Promise<void>) | null = null;

  /** Письмо открыто из результатов поиска по всему ящику: видно, в какой папке оно лежит */
  $: folderName = $mailSearchResultsShown ? mailFolderName($message.folder) : "";
  $: showFolderLabel = !readOnly && !!folderName;
  $: folderTitle = folderName ? mailFolderTitle($message.folder, appGlobal.emailAccounts.length > 1) : "";

  $: tags = message.tags;
  $: density = normalizeUIDensity($uiDensitySetting.value);
  $: avatarSize = density == "extra-compact"
    ? 24
    : density == "compact"
      ? 28
      : density == "large" ? 40 : 32;

  let readDelaySetting = getLocalStorage("mail.read.after", 0); // 0 = Immediately; -1 = Manually; 1 to 20 = delay in seconds
  $: readDelay = $readDelaySetting.value;
  $: catchErrors(() => markMessageAsRead(message, readDelay), backgroundError);
  let readTimeout: NodeJS.Timeout;
  function markMessageAsRead(message: EMail, readDelay: number) {
    // Иначе таймер прошлого письма срабатывает после перехода на прочитанное письмо
    // или в ручном режиме и помечает прочитанным письмо, которое уже не открыто
    clearTimeout(readTimeout);
    if (message.isRead) {
      return;
    }
    if (readDelay < 0) {
      return;
    }
    if (readDelay == 0) {
      readDelay = 0.2; // Avoid that normal scrolling marks all msgs as read
    }
    readTimeout = setTimeout(() => {
      message.markRead(true)
        .catch(message.folder.account.errorCallback);
    }, readDelay * 1000);
  }
  onDestroy(() => {
    clearTimeout(readTimeout);
  });

  // «Читает» для коллег по общему ящику, пока письмо открыто
  let stopViewing: () => void = () => {};
  let viewing: EMail | null = null;
  $: trackViewing(readOnly ? null : message);
  function trackViewing(viewed: EMail | null) {
    if (viewed === viewing) return;
    viewing = viewed;
    // Сначала новое, затем снятие старого: то же письмо не мигает у коллег «закрыл — открыл».
    let stopPrevious = stopViewing;
    stopViewing = beginCollisionActivity(viewed, "viewing");
    stopPrevious();
  }
  onDestroy(() => stopViewing());

  let isEncryptionExpanded = false;
  /** Повтор загрузки получателей после сбоя */
  let headerLoadAttempt = 0;
  $: $message, closeEncryption()
  function closeEncryption() {
    isEncryptionExpanded = false;
  }

  // TODO Duplicated in MailApp.svelte
  $: selectPerson(message?.contact);
  function selectPerson(contact: PersonOrGroup | PersonUID) {
    if (contact instanceof PersonUID) {
      contact = contact.findPerson();
    }
    if (!(contact instanceof Person)) {
      return;
    }
    $selectedPerson = contact;
  }

  async function onTagRemove(tag: Tag) {
    await message.removeTag(tag);
  }

  function onNextMessage() {
    message = neighbourMessage(message, false) ?? message;
  }
  function onPreviousMessage() {
    message = neighbourMessage(message, true) ?? message;
  }
</script>

<style>
  .message-header {
    min-height: 0;
    padding: var(--message-header-padding-block-start, 10px)
      var(--message-header-padding-inline, 20px)
      var(--message-header-padding-block-end, 10px);
    background-color: color-mix(in srgb, var(--message-viewer-bg, var(--main-bg)) 94%, var(--offset-bg));
    border: 0;
    border-radius: 0 0 var(--border-radius) var(--border-radius);
    box-shadow: 0 1px 0 color-mix(in srgb, var(--border) 22%, transparent);
    z-index: 1;
    container-type: inline-size;
    container-name: message-header;
    transition: padding 180ms ease, background-color 180ms ease, box-shadow 180ms ease;
  }
  .message-meta,
  .identity-row,
  .message-actions,
  .subject-tools {
    align-items: center;
  }
  .message-meta {
    gap: 10px;
    min-width: 0;
  }
  .message-meta :global(.avatar) {
    flex: 0 0 auto;
  }
  .message-details,
  .sender,
  .message-actions {
    min-width: 0;
  }
  .on-behalf {
    align-items: baseline;
    flex-wrap: wrap;
    column-gap: 0.375em;
    min-width: 0;
  }
  .on-behalf-label {
    opacity: 0.7;
  }
  .message-actions {
    flex: 0 1 auto;
    flex-wrap: wrap;
    max-width: 100%;
    overflow: visible;
  }
  .message-actions :global(.buttons) {
    min-width: 0;
    max-width: 100%;
  }
  .message-details {
    gap: 1px;
    flex: 1 1 0;
  }
  .identity-row {
    min-width: 0;
    min-height: var(--message-toolbar-control-size, 30px);
    gap: 8px;
  }
  .identity-spacer {
    min-width: 0;
    flex: 1 1 auto;
  }
  .sender {
    align-items: center;
    overflow: hidden;
    font-weight: 650;
  }
  .sender-name,
  .sender :global(.recipient),
  .sender :global(.recipient .name),
  .sender :global(.recipient .full-email) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tags {
    min-width: 0;
    max-width: 100%;
    flex: 0 1 auto;
    margin-inline-start: 4px;
    overflow: visible;
  }
  .tags :global(.tag-list) {
    min-width: 0;
    max-width: 100%;
  }
  .subject {
    /* Многоточие работает только у блочного элемента, не у flex. */
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
    font-size: calc(15px * var(--ui-font-scale, 1));
    line-height: 1.25;
    letter-spacing: -0.015em;
  }
  .sender-email {
    font-weight: normal;
    margin-inline-start: 4px;
  }
  .sender :global(.domain) {
    font-weight: normal;
  }
  .outgoing .sender-name {
    font-weight: normal;
    color: color-mix(in srgb, var(--message-viewer-fg, var(--main-fg)) 68%, transparent);
  }
  .recipients {
    min-width: 0;
    justify-content: start;
    gap: 1px;
    overflow: hidden;
  }
  .recipients > hbox {
    min-width: 0;
    align-items: baseline;
    overflow: hidden;
  }
  .recipients :global(.persons) {
    min-width: 0;
    max-height: none;
    font-size: inherit;
    line-height: 1.3;
  }
  .recipients .label {
    margin-block-start: 2px;
    margin-inline-end: 6px;
    flex-shrink: 0;
  }
  .to {
    color: color-mix(in srgb, var(--message-viewer-fg, var(--main-fg)) 68%, transparent);
  }
  .cc, .bcc {
    color: color-mix(in srgb, var(--message-viewer-fg, var(--main-fg)) 68%, transparent);
  }
  .outgoing .to {
    font-weight: bold;
    color: inherit;
  }
  .date {
    align-self: center;
    margin-inline: 2px 4px;
    font-weight: 300;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .subject-line {
    min-width: 0;
    flex-wrap: nowrap;
    align-items: center;
    min-height: 22px;
    margin-block-end: 6px;
    gap: 8px;
  }
  .subject-tools {
    flex-shrink: 0;
    gap: 2px;
  }
  .folder-label {
    align-self: center;
    align-items: center;
    gap: 4px;
    max-width: 220px;
    margin-inline-end: 6px;
    padding: 1px 8px;
    border-radius: 4px;
    color: color-mix(in srgb, var(--main-fg, var(--fg)) 72%, transparent);
    background-color: color-mix(in srgb, var(--main-fg, var(--fg)) 7%, transparent);
    white-space: nowrap;
  }
  .folder-label :global(svg) {
    flex-shrink: 0;
  }
  .folder-label-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Единая сетка кнопок справа: рамка 28×28, иконка 16px, радиус 6px,
   * одинаковые наведение, выбор и фокус (ритм 4px). */
  .message-header .subject-tools :global(button) {
    box-sizing: border-box;
    min-width: 28px;
    height: 28px;
    padding: 0;
    margin: 0;
    border: 1px solid transparent;
    border-radius: 6px;
    align-items: center;
    justify-content: center;
  }
  .message-header .subject-tools :global(button .icon) {
    align-items: center;
    justify-content: center;
  }
  .message-header .subject-tools :global(button svg) {
    width: 16px;
    height: 16px;
    stroke-width: 1.5px;
  }
  .message-header .subject-tools :global(button:focus-visible) {
    outline: 2px solid var(--icon-primary);
    outline-offset: 1px;
  }
  .message-header .subject-tools :global(.message-zoom) {
    gap: 2px;
    margin-inline-end: 0;
  }
  .message-header .subject-tools :global(.related-trigger) {
    margin-inline-end: 0;
  }
  .message-header .subject-tools :global(.related-trigger.has-results) {
    padding-inline: 6px;
  }
  .message-header .subject-tools :global(.island) {
    gap: 2px;
  }
  .display-mode {
    justify-content: end;
  }
  .message-header :global(.show-reply) {
    margin-block: 4px 5px;
    padding: 4px 8px;
    border: 0;
    border-radius: 8px;
    background-color: color-mix(in srgb, var(--border) 18%, transparent);
  }
  .message-header :global(.error) {
    margin-inline: -4px -12px;
  }
  @media (max-width: 600px)  {
    .message-header {
      min-height: 0;
      padding-inline: 16px 8px;
      padding-block: 8px;
    }
    .display-mode {
      display: none;
    }
    .date {
      margin-inline-end: 2px;
    }
  }
  @container message-header (max-width: 900px) {
    .identity-row {
      align-items: flex-start;
      flex-wrap: wrap;
      row-gap: 4px;
    }
    .identity-spacer {
      display: none;
    }
    .sender {
      flex: 1 1 auto;
    }
    .message-actions {
      flex: 1 1 100%;
      justify-content: flex-start;
    }
    .message-actions :global(.buttons) {
      flex: 1 1 auto;
      flex-wrap: wrap;
      justify-content: flex-start;
    }
    .tags {
      flex: 1 1 auto;
    }
  }
  @container message-header (max-width: 720px) {
    .subject-line {
      flex-wrap: wrap;
    }
    .subject {
      flex: 1 1 100%;
    }
    .subject-tools {
      margin-inline-start: auto;
      /* Масштаб, фон и вид письма переносятся на вторую строку,
       * а не вылезают за правый край узкой области письма. */
      flex-shrink: 1;
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
      justify-content: flex-end;
      row-gap: 2px;
    }
    .message-meta {
      align-items: flex-start;
    }
    /* Имя получателя обрезается многоточием, а не рвётся по словам
     * с доменом и запятой в отдельных столбцах. */
    /* Список занимает всю строку: иначе его ширина считается на отступ
     * кнопки «+N» меньше и имя сокращается без необходимости. */
    .recipients :global(.persons) {
      flex: 1 1 auto;
    }
    .recipients :global(.recipient) {
      min-width: 0;
      max-width: calc(100% - 0.6em);
      white-space: nowrap;
    }
    /* Сначала сокращается имя (но не до нуля), затем домен. */
    .recipients :global(.recipient .name) {
      flex: 0 10000 auto;
      min-width: min(4em, 100%);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .recipients :global(.recipient .domain) {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .message-actions {
      flex-wrap: wrap;
      justify-content: flex-start;
    }
    .message-actions :global(.buttons) {
      flex-wrap: wrap;
      justify-content: flex-start;
    }
  }
  /* Совсем узкая область письма на компьютере (телефон раскладывается сам,
   * через isSmall): аватар остаётся рядом с именем, а кнопки и получатели
   * занимают всю ширину под ним, а не узкий столбец справа от аватара. */
  @media (min-width: 601px) {
    @container message-header (max-width: 480px) {
      .message-details,
      .identity-row {
        display: contents;
      }
      .message-meta {
        flex-wrap: wrap;
        align-items: center;
        row-gap: 4px;
      }
      .sender {
        flex: 1 1 0;
      }
      /* Получатели и подробности шифрования (дети .message-details) */
      .message-actions,
      .message-details > :global(*) {
        flex: 1 1 100%;
      }
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .message-header {
      transition: none;
    }
  }
</style>
