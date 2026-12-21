<svelte:window on:pointerdown|capture={onPointerDownAnywhere} on:pointermove={onPointerMoveAnywhere} />
<!-- svelte-ignore a11y_no_static_element_interactions -->
<hbox flex
  bind:this={messageE}
  class="message"
  class:incoming={!displayOutgoing}
  class:outgoing={displayOutgoing}
  class:wide={wideBubble}
  class:followup
  deliveryStatus={$message instanceof ChatMessage ? $message.deliveryStatus : DeliveryStatus.Unknown}
  on:pointerenter={onHoverStart}
  on:pointerleave={onHoverEnd}
  on:contextmenu={event => contextMenu.onContextMenu(event)}
  >
  <ContextMenu bind:this={contextMenu}>
    <MenuItem onClick={() => copyMessageText(message)} label={$t`Copy`} icon={CopyIcon} iconSize="16px" />
    {#if $message instanceof ChatMessage && $message.canEdit}
      <MenuItem onClick={() => editMessage(message)} label={$t`Edit`} icon={EditIcon} iconSize="16px" />
    {/if}
    {#if $message instanceof ChatMessage && $message.canReply}
      <MenuItem onClick={() => replyToMessage(message)} label={$t`Reply`} icon={ReplyIcon} iconSize="16px" />
    {/if}
    <!-- Mail shown as a chat has no delete here: that would delete the email itself -->
    {#if $message instanceof ChatMessage && $message.canDeleteForOthers}
      <MenuItem onClick={() => deleteMessage(message)} label={$t`Delete for myself`} icon={TrashIcon} iconSize="16px" />
      <MenuItem onClick={() => deleteMessageForOthers(message)} label={$t`Delete for everybody`} icon={TrashIcon} iconSize="16px" />
    {:else if $message instanceof ChatMessage && $message.deletesOnlyLocally}
      <MenuItem onClick={() => deleteMessageForMyself(message)} label={$t`Delete for myself`} icon={TrashIcon} iconSize="16px" />
    {:else if $message instanceof ChatMessage}
      <MenuItem onClick={() => deleteMessage(message)} label={$t`Delete`} icon={TrashIcon} iconSize="16px" />
    {/if}
  </ContextMenu>
  {#if !displayOutgoing}
    <vbox class="avatar"  from={$author?.name}>
      {#if author?.picture && !followup}
        <PersonPicture person={author} size={32} />
      {/if}
    </vbox>
  {/if}
  <vbox class="right">
    {#if !(fastFollowup && hideHeaderFollowup)}
      <hbox class="meta font-smallest" class:singlechat={!isGroupChat}>
        {#if !displayOutgoing && !followup}
          <hbox class="from value">{$author?.name}</hbox>
        {/if}
        <hbox flex>
          <slot name="above-center" />
        </hbox>
        {#if isEdited}
          <hbox class="edited value" title={$t`The sender edited this message`}>{$t`edited`}</hbox>
        {/if}
        <hbox class="time value">{getDateTimeString($message.sent)}</hbox>
        {#if displayOutgoing && deliveryLabel}
          <!-- Как в мессенджерах: часы — отправляется, ✓ — на сервере, ✓✓ — доставлено, синие ✓✓ — прочитано -->
          <hbox class="delivery" class:seen={deliveryStatus == DeliveryStatus.Seen}
            title={deliveryLabel} aria-label={deliveryLabel} role="img">
            {#if deliveryStatus == DeliveryStatus.Sending}
              <ClockIcon size="12" />
            {:else if deliveryStatus == DeliveryStatus.Server}
              <CheckIcon size="13" />
            {:else}
              <CheckCheckIcon size="13" />
            {/if}
          </hbox>
        {/if}
      </hbox>
    {/if}
    {#if showActions && (showActionBar || sideReactions)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <vbox class="hover-popup-anchor" on:pointerdown={() => pinned = true}>
        <!-- На компьютере обе панели сбоку от пузыря, на свободной стороне ленты:
          над и под пузырём они закрывали имя, время, текст и соседние сообщения -->
        <vbox class="side-popups" class:side={sidePopups}
          style={sidePopups && sideSpace ? `max-width: ${sideSpace}px` : ""}>
          {#if showActionBar}
            <vbox class="hover-above-msg">
              <ActionBar {message} />
            </vbox>
          {/if}
          {#if sideReactions}
            <vbox class="hover-after-msg">
              <ReactionBar {message} bind:isOpen={showActions} />
            </vbox>
          {/if}
        </vbox>
      </vbox>
    {/if}
    <Attachments message={$message} hideFilenames={linkedFilenames} />
    {#if links.length}
      <vbox class="links">
        {#each links as link}
          <LinkCard {link} message={$message} />
        {/each}
      </vbox>
    {/if}
    {#if hasBody || $$slots.bubble}
      <vbox class="bubble" class:deleted={isDeletedForAll}>
        {#if $message.inReplyTo}
          {#if quotedVisible}
            <div class="quote font-small">
              <span class="quote-author">{quoted.from?.name ?? ""}</span>
              <span class="quote-text">{quoteSnippet(quoted) || $t`File`}</span>
            </div>
          {:else}
            <!-- Исходное удалено или не загружено: короткая приглушённая строка вместо пустой цитаты -->
            <div class="quote-missing font-smallest">
              <ReplyIcon size="12" aria-hidden="true" />
              <span>{$t`Reply to a deleted message`}</span>
            </div>
          {/if}
        {/if}
        {#if $$slots.menu}
          <hbox class="menu" class:openMenuOnMessageHover>
            <slot name="menu" />
          </hbox>
        {/if}
        <slot name="inner-top" />
          <div class="text value font-normal">
            {#if renderHTML}
              {@html restrictHTMLForAppDOM($message.html || "")}
            {/if}
            <!-- TODO Security: Jail HTML into untrusted <iframe> for additional protection.
            <WebView title={$t`Text`} html={$message.html || ""} {headHTML} autoSize />
            -->
            <slot name="bubble" />
          </div>
        <slot name="inner-bottom" />
      </vbox>
    {/if}
    {#if isFailed}
      <hbox class="send-failed font-smallest" role="status">
        <hbox class="send-failed-label">{$t`Not sent`}</hbox>
        <Button
          label={$t`Retry`}
          icon={RetryIcon}
          iconSize="14px"
          plain
          onClick={onRetry}
          />
      </hbox>
    {/if}
    {#if showReactions && $reactions.length > 0}
      <hbox class="reactions" class:cloak={showActions}>
        {#each [...$reactions.entries()] as [sender, emoji]}
          <hbox class="reaction" title={emoji + " " + sender?.name}>{emoji}</hbox>
        {/each}
      </hbox>
    {/if}
    {#if !sidePopups && showReactions && showActions && canReact}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <vbox class="hover-popup-anchor" class:haveReaction={$reactions.length} on:pointerdown={() => pinned = true}>
        <vbox class="hover-after-msg">
          <ReactionBar {message} bind:isOpen={showActions} />
        </vbox>
      </vbox>
    {/if}
  </vbox>
</hbox>

<script lang="ts">
  import { restrictHTMLForAppDOM } from "../../../logic/util/convertHTML";
  import type { Message } from "../../../logic/Abstract/Message";
  import { assert } from "../../../logic/util/util";
  import { ChatMessage, DeliveryStatus } from "../../../logic/Chat/ChatMessage";
  import { Group } from "../../../logic/Abstract/Group";
  import { Person } from "../../../logic/Abstract/Person";
  import cssContent from "../../Mail/Message/content.css?inline";
  import cssBody from "../../Mail/Message/content-body.css?inline";
  import cssFont from "../../asset/font/Karla.css?inline";
  import { ChatPersonUID } from "../../../logic/Chat/ChatPersonUID";
  import { appGlobal } from "../../../logic/app";
  import ReactionBar from "./ReactionBar.svelte";
  import { onDestroy } from "svelte";
  import LinkCard from "./LinkCard.svelte";
  import type { ChatLinkRef } from "../../../logic/Chat/Jackdaw/JackdawChatProtocol";
  import { linkedEmailAttachment } from "../../../logic/Chat/Jackdaw/chatLinks";
  import CheckIcon from "lucide-svelte/icons/check";
  import CheckCheckIcon from "lucide-svelte/icons/check-check";
  import ClockIcon from "lucide-svelte/icons/clock";
  import ReplyIcon from "lucide-svelte/icons/corner-up-left";
  function htmlToPlain(html: string): string {
    return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ");
  }
  import { quoteSnippet } from "../replyState";
  import ActionBar from "./ActionBar.svelte";
  import PersonPicture from "../../Contacts/Person/PersonPicture.svelte";
  import WebView from "../../Shared/WebView.svelte";
  import Attachments from "./Attachments.svelte";
  import { getDateTimeString } from "../../Util/date";
  import Button from "../../Shared/Button.svelte";
  import RetryIcon from "lucide-svelte/icons/rotate-cw";
  import { t } from "../../../l10n/l10n";
  import ContextMenu from "../../Shared/Menu/ContextMenu.svelte";
  import MenuItem from "../../Shared/Menu/MenuItem.svelte";
  import CopyIcon from "lucide-svelte/icons/copy";
  import EditIcon from "lucide-svelte/icons/pencil";
  import TrashIcon from "lucide-svelte/icons/trash-2";
  import { copyMessageText, deleteMessage, deleteMessageForMyself, deleteMessageForOthers, editMessage, replyToMessage } from "./messageActions";

  export let message: Message;
  let contextMenu: ContextMenu;
  export let previousMessage: Message = null;
  export let hideHeaderFollowup = false;
  export let openMenuOnMessageHover = false;
  export let showReactions = true;
  /** Всплывающая панель «копировать/удалить/ответить». Вид чата писем показывает свою панель. */
  export let showActionBar = true;
  /** Allow a caller to render sanitized content in a dedicated renderer. */
  export let renderHTML = true;
  /** Optional display-only direction for messages whose model flag is incomplete. */
  export let outgoingOverride: boolean | null = null;
  /** Optional display-only direction for the previous message. */
  export let previousOutgoingOverride: boolean | null = null;
  /** Give rich mail cards a stable width so embedded HTML cannot collapse them. */
  export let wideBubble = false;

  $: isGroupChat = ($message as ChatMessage).to?.contact instanceof Group;
  $: author = (($message instanceof ChatMessage && $message.from) || $message.contact) as ChatPersonUID | Person | Group;
  /** Сообщение, на которое это — ответ: ищем в загруженной истории чата */
  $: quoted = $message.inReplyTo && $message instanceof ChatMessage
    ? $message.to?.messages.find(m => m.id == $message.inReplyTo) as ChatMessage | undefined
    : undefined;
  /** Удалённое у всех исходное не цитируем: его текст не должен оставаться в ответах.
   * `$quoted` — подписка: исходное могут удалить уже после ответа. */
  $: quotedVisible = !!$quoted && ($quoted as any).deletedForAll !== true;
  $: isEdited = (($message as any).edited ?? false) === true;
  $: isDeletedForAll = (($message as any).deletedForAll ?? false) === true;
  $: previousAuthor = (previousMessage instanceof ChatMessage && previousMessage.from) || previousMessage?.contact;
  $: displayOutgoing = outgoingOverride ?? $message.outgoing;
  $: previousDisplayOutgoing = previousOutgoingOverride ?? previousMessage?.outgoing;
  $: followup = author == previousAuthor && // same author
    displayOutgoing == previousDisplayOutgoing;
  $: fastFollowup = followup &&
    $message.sent.getTime() - previousMessage.sent.getTime() < 5 * 60 * 1000; // < 5 mins apart
  $: reactions = $message.reactions;
  /** Письма и события, которыми поделились в чате */
  $: links = ($message as { links?: ChatLinkRef[] }).links ?? [];
  /** Письма, отправленные карточкой: файл .eml открывается с карточки, отдельный файл не показываем */
  $: linkedFilenames = links.map(link => linkedEmailAttachment($message, link)?.filename).filter(Boolean) as string[];
  $: deliveryStatus = $message instanceof ChatMessage ? $message.deliveryStatus : DeliveryStatus.Unknown;
  $: deliveryLabel = deliveryStatus == DeliveryStatus.Sending ? $t`Sending…`
    : deliveryStatus == DeliveryStatus.Server ? $t`Message sent`
    : deliveryStatus == DeliveryStatus.User ? $t`Delivered`
    : deliveryStatus == DeliveryStatus.Seen ? $t`Read by recipient`
    : "";
  /** Есть что показать в пузыре. Сообщение только с файлом и пустым абзацем — без пузыря. */
  $: hasBody = isDeletedForAll || !!$message.rawText?.trim() ||
    ($message.hasHTML && (/<(img|video|table|hr)\b/i.test($message.html) || !!htmlToPlain($message.html).trim()));
  /** Своё сообщение не дошло до сервера: показываем это и даём отправить снова */
  $: isFailed = displayOutgoing && $message instanceof ChatMessage && $message.deliveryStatus == DeliveryStatus.Failed;
  /** Панель реакций — только где протокол их поддерживает (у писем — как раньше) */
  $: canReact = !($message instanceof ChatMessage) || $message.canReact;
  /** На телефоне свободного места сбоку нет: там панели над и под пузырём */
  const sidePopups = !appGlobal.isMobile;
  $: sideReactions = sidePopups && showReactions && canReact;

  async function onRetry() {
    assert(message instanceof ChatMessage, "Only chat messages can be sent again");
    await message.to.sendMessage(message);
  }

  $: headHTML = `<style>\n${cssBody}\n${cssContent}\n</style>`;

  let showActions = false; // on hover (desktop) or long press (mobile)
  let hoverTimer: NodeJS.Timeout | null = null;
  /** Указатель ушёл с сообщения: панели скрываются не сразу, чтобы до них можно было дотянуться */
  let leaveTimer: NodeJS.Timeout | null = null;
  /** Время, за которое указатель переходит с пузыря на панель реакций и не теряет её */
  const kHideDelayMs = 1000;
  /** Насколько дальше сообщения и панелей указатель ещё «идёт к панели» */
  const kNearPx = 32;
  function onHoverStart() {
    clearTimeout(leaveTimer);
    leaveTimer = null;
    if (hoverTimer || showActions) {
      return;
    }
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      measureSideSpace();
      showActions = true;
    }, 300)
  }
  let messageE: HTMLElement;
  /** Свободное место сбоку от сообщения: там панели помещаются в один ряд, иначе — в два */
  let sideSpace = 0;
  /** Отступы сообщения в ленте (`.message` margin) и зазор до пузыря */
  const kSideGapPx = 20 + 32 + 8;
  function measureSideSpace() {
    if (!sidePopups || !messageE?.parentElement) {
      return;
    }
    sideSpace = Math.max(0, messageE.parentElement.clientWidth - messageE.offsetWidth - kSideGapPx);
  }
  /** Пользователь нажал на панель (меню «Удалить», все смайлики): панель остаётся,
   * пока он не нажмёт в другом месте, даже если указатель ушёл с сообщения */
  let pinned = false;
  $: if (!showActions) {
    pinned = false;
  }
  function onPointerDownAnywhere(event: PointerEvent) {
    if (!pinned) {
      return;
    }
    let target = event.target as Element | null;
    // Меню и окна выбора смайликов показываются поверх окна, вне сообщения
    if (messageE?.contains(target) || target?.closest?.('[role="menu"], [role="dialog"], .svelteui-Popper-root, .popup')) {
      return;
    }
    pinned = false;
    showActions = false;
  }
  function onHoverEnd() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    if (pinned) {
      return;
    }
    scheduleHide();
  }
  function scheduleHide() {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      leaveTimer = null;
      showActions = false;
    }, kHideDelayMs);
  }
  /** Пока указатель рядом с сообщением или его панелями (идёт к ним по диагонали, через соседние
   * сообщения), панели не скрываются: на Windows путь до панели часто проходит мимо пузыря. */
  function onPointerMoveAnywhere(event: PointerEvent) {
    if (!leaveTimer || !messageE) {
      return;
    }
    let rects = [messageE, ...messageE.querySelectorAll(".side-popups, .hover-after-msg, .hover-above-msg")]
      .map(element => element.getBoundingClientRect())
      .filter(rect => rect.width && rect.height);
    let near = rects.some(rect =>
      event.clientX >= rect.left - kNearPx && event.clientX <= rect.right + kNearPx &&
      event.clientY >= rect.top - kNearPx && event.clientY <= rect.bottom + kNearPx);
    if (near) {
      scheduleHide();
    }
  }
  onDestroy(() => {
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
  });
</script>

<style>
  .message {
    margin: 16px 32px 0 20px;
    max-width: 75%;
    min-width: 0;
    /* Override the global hbox[flex] rule: message rows must size to their content. */
    flex: 0 1 auto;
  }
  .message.wide {
    flex: 0 0 75%;
    width: 75%;
    min-width: 0;
    box-sizing: border-box;
  }
  .message.wide.incoming {
    margin-inline-start: 20px;
    margin-inline-end: auto;
  }
  .message.wide.outgoing {
    margin-inline-start: auto;
    margin-inline-end: 32px;
  }
  .message.wide > .right {
    flex: 1 1 auto;
    min-width: 0;
  }
  .message.wide .bubble {
    min-width: 0;
    box-sizing: border-box;
  }
  .body-state {
    display: block;
    min-height: 1.2em;
  }
  .incoming {
    align-self: flex-start;
  }
  .outgoing {
    align-self: flex-end;
  }
  /** Speech bubble */
  .message .bubble {
    position: relative; /* arrows are relative to this */
    border-bottom-right-radius: 12px;
    border-bottom-left-radius: 12px;
    padding: 7px 15px;
  }
  .incoming .bubble {
    background-color: var(--chat-bubble-incoming-bg);
    color: var(--chat-bubble-incoming-fg);
    border-top-right-radius: 12px;
    box-shadow: 1px 1px 2px 0px rgba(0, 0, 0, 7%);
  }
  .outgoing .bubble {
    background-color: var(--chat-bubble-outgoing-bg);
    color: var(--chat-bubble-outgoing-fg);
    border-top-left-radius: 12px;
    box-shadow: 1px 1px 2px 0px rgba(0, 0, 0, 15%);
  }
  .message.followup {
    margin-block-start: 3px;
  }

  /** Speech bubble arrow */
  .message:not(.followup) .bubble::before {
    content: '';
    position: absolute; /* relative to .bubble position: relative */
    border-style: solid;
  }
  .incoming .bubble::before {
    top: 0;
    left: -10px;
    border-width: 10px 0 0 10px;
    border-color: var(--chat-bubble-incoming-bg) transparent transparent transparent;
  }
  .outgoing .bubble::before {
    top: 0;
    left: 100%;
    border-width: 10px 10px 0 0;
    border-color: var(--chat-bubble-outgoing-bg) transparent transparent transparent;
  }
  .incoming.followup .bubble {
    border-top-left-radius: 12px;
  }
  .outgoing.followup .bubble {
    border-top-right-radius: 12px;
  }

  .avatar {
    margin-block-start: 3px;
    margin-inline-end: 4px;
    min-width: 32px;
  }
  .meta {
    align-items: end;
    margin-block-end: 2px;
    color: #818181;
  }
  .edited {
    margin-inline-end: 6px;
    opacity: 0.7;
    font-style: italic;
  }
  .quote {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-block-end: 6px;
    padding: 4px 8px;
    border-inline-start: 3px solid var(--selected-border, currentColor);
    border-radius: 4px;
    background-color: var(--hover-bg);
    max-width: 100%;
  }
  .quote-author {
    font-weight: 600;
  }
  .quote-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.85;
  }
  .quote-missing {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-block-end: 4px;
    font-style: italic;
    opacity: 0.6;
  }
  .bubble.deleted .text {
    font-style: italic;
    opacity: 0.7;
  }
  .meta.singlechat {
    color: #999999;
  }
  .incoming .meta {
    margin-inline-start: 14px;
  }
  .outgoing .meta {
    justify-content: end;
    margin-inline-end: 10px;
  }
  .from {
    margin-inline-end: 16px;
  }
  .from:not(.singlechat) {
    font-size: medium;
    font-weight: 500;
    color: var(--fg);
  }
  .text {
    overflow-wrap: anywhere;
  }
  .text > :global(p) {
    margin: 0;
  }

  .text :global(blockquote) {
    border-left: 3px solid grey;
    padding-inline-start: 16px;
    margin-inline-start: 0px;
  }
  .text :global(pre) {
    white-space: pre-wrap !important;
  }
  .text :global(*) {
    text-wrap: wrap !important;
    overflow-wrap: anywhere !important;
  }

  .reactions {
    z-index: 1;
    align-self: flex-end;
    margin-block-start: -6px;
    margin-inline-end: 16px;
    padding: 0px 4px;
    border: 2px solid transparent;
    border-radius: 20px;
    /* Цвета темы: жёсткий white давал белую плашку в тёмной теме */
    background-color: var(--main-bg);
    color: var(--main-fg);
    box-shadow: 1px 1px 2px 0px rgba(0, 0, 0, 10%);
  }
  .links {
    align-items: flex-start;
  }
  .outgoing .links {
    align-items: flex-end;
  }
  .delivery {
    align-items: center;
    margin-inline-start: 4px;
    opacity: 0.6;
  }
  .delivery.seen {
    opacity: 1;
    color: var(--selected-border, #2a8bf2);
  }
  .hover-popup-anchor {
    position: relative;
    height: 0;
    width: 100%;
    overflow: visible;
  }
  .hover-above-msg,
  .hover-after-msg {
    position: absolute;
    z-index: 2;
    align-self: flex-end;
    margin-inline-end: 16px;
    min-width: max-content;
    padding: 0px 4px;
    border: 1px solid var(--border);
    border-radius: 20px;
    background-color: var(--main-bg);
    color: var(--main-fg);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 20%);
  }
  .hover-above-msg {
    bottom: 0px;
    right: 10px;
  }
  /* Сбоку от пузыря, на свободной стороне ленты (сообщение не шире 75 %) */
  .side-popups.side {
    position: absolute;
    top: 0;
    z-index: 2;
    width: max-content;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  /* Панель действий — ближе к пузырю, реакции — за ней; без места — второй строкой */
  /* Зазор до пузыря — отступ самой панели, а не пустое место: указатель проходит его, не теряя панель */
  .outgoing .side-popups.side {
    right: 100%;
    padding-inline-end: 8px;
    flex-direction: row-reverse;
  }
  .incoming .side-popups.side {
    left: 100%;
    padding-inline-start: 8px;
  }
  .side-popups.side .hover-above-msg,
  .side-popups.side .hover-after-msg {
    position: static;
    align-self: auto;
    margin-inline-end: 0;
  }
  .hover-after-msg {
    top: 0px;
    right: 10px;
  }
  /** avoid that the following messages move oh hover */
  .reactions.cloak {
    visibility: hidden;
  }
  .hover-after-msg.haveReaction {
    margin-block-start: -24px;
  }

  .menu {
    display: none;
  }
  .message:hover .menu.openMenuOnMessageHover,
  .menu:hover,
  .message:has(.meta:hover) .menu {
    display: flex;
    position: absolute;
    height: 24px;
    max-height: 24px;
    top: -30px;
    right: 10%;
    align-items: center;
    justify-content: end;
    overflow: hidden;
    text-overflow: ellipsis;
    background-color: var(--leftbar-bg);
    color: var(--leftbar-fg);
    padding: 0px 4px;
    border: 2px solid transparent;
    border-radius: 20px;
    box-shadow: 1px 1px 2px 0px rgba(0, 0, 0, 10%);
    z-index: 1;
  }
  .menu > * {
    margin-inline-start: 8px;
  }
  .menu :global(svg) {
    stroke-width: 1.5px;
  }

  .outgoing[deliveryStatus=sending] {
    opacity: 70%;
  }
  .send-failed {
    align-self: flex-end;
    align-items: center;
    gap: 4px;
    margin-block-start: 2px;
    margin-inline-end: 10px;
    color: var(--error-fg, #b00020);
  }
</style>
