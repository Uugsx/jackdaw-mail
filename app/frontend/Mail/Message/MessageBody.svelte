<vbox flex class="message-body" style:zoom={plaintextZoom} style:width={plaintextZoomWidth}>
  {#if !$message.loadedBody}
    {#key loadAttempt}
      {#await loadMessageBody()}
        <!-- Появляется с задержкой CSS, а не таймером: таймер перезапускался
          при каждом изменении письма, и вместо загрузки была пустая область -->
        <vbox class="body-loading" role="status" aria-busy="true">
          <Spinner size="24px" />
          <span>{$t`Loading...`}</span>
        </vbox>
      {:catch ex}
        <ErrorMessage {ex} onRetry={retryLoad} />
      {/await}
    {/key}
  {:else if mode == DisplayMode.HTML}
    <HTMLDisplay html={translatedHTML ?? $message.html} allowExternalImages={false} allowImageOpen {zoom} on:zoomwheel />
  {:else if mode == DisplayMode.HTMLWithExternal}
    <HTMLDisplay html={translatedHTML ?? $message.html} allowExternalImages={true} allowImageOpen {zoom} on:zoomwheel />
  {:else if mode == DisplayMode.Plaintext}
    <PlaintextDisplay plaintext={translatedText ?? $message.text} />
    <!--<HTMLDisplay html={convertTextToHTML($message.text)} />-->
  {:else if mode == DisplayMode.Source}
    {#key loadAttempt}
      {#await message.loadMIME()}
        {$t`Loading...`}
      {:then}
        <PlaintextDisplay plaintext={getSource($message)} />
      {:catch ex}
        <!-- Без этого при ошибке загрузки висело «Загрузка…» навсегда -->
        <ErrorMessage {ex} onRetry={retryLoad} />
      {/await}
    {/key}
  {:else if mode == DisplayMode.Thread}
    <!-- Thread view unfinished; show HTML until implemented -->
    <HTMLDisplay html={translatedHTML ?? $message.html} allowExternalImages={false} allowImageOpen {zoom} on:zoomwheel />
  {:else}
    {$t`Unknown display mode`}
  {/if}
</vbox>

<script lang="ts">
  import type { EMail } from "../../../logic/Mail/EMail";
  import HTMLDisplay from "./HTMLDisplay.svelte";
  import PlaintextDisplay from "./PlaintextDisplay.svelte";
  import ErrorMessage from "../../Shared/ErrorMessageInline.svelte";
  import Spinner from "../../Shared/Spinner.svelte";
  import { t } from "../../../l10n/l10n";
  import { getMessageTranslation } from "./messageTranslation";
  import {
    getMessageContentRenderingSetting,
    normalizeMessageContentRendering,
  } from "./messageViewerAppearance";

  export let message: EMail;
  export let zoom = 100;

  let messageAccount = message?.folder?.account;
  let modeSetting = getMessageContentRenderingSetting(messageAccount);
  $: messageAccount = $message?.folder?.account ?? message?.folder?.account;
  $: modeSetting = getMessageContentRenderingSetting(messageAccount);
  $: mode = normalizeMessageContentRendering($modeSetting.value) as DisplayMode;
  $: message.loadExternalImages = mode == DisplayMode.HTMLWithExternal;
  $: plaintextZoom = mode == DisplayMode.Plaintext || mode == DisplayMode.Source ? zoom / 100 : undefined;
  $: plaintextZoomWidth = plaintextZoom && plaintextZoom != 1 ? `calc(100% / ${plaintextZoom})` : undefined;

  // Перевод показывается на месте текста; оригинал не меняется
  $: translation = getMessageTranslation(message);
  $: translationKind = mode == DisplayMode.Plaintext ? "text" as const : "html" as const;
  $: translationSource = !$message.loadedBody || mode == DisplayMode.Source ? null
    : translationKind == "text" ? $message.text ?? "" : $message.html;
  $: if (translationSource != null) {
    translation.setDisplayed(translationKind, translationSource);
  }
  $: translatedResult = $translation && translationSource != null
    ? translation.resultFor(translationKind, translationSource)
    : null;
  $: translatedHTML = translationKind == "html" ? translatedResult : null;
  $: translatedText = translationKind == "text" ? translatedResult : null;

  /** Повтор после сбоя и смена письма: `{#key}` запускает загрузку заново */
  let loadAttempt = 0;
  let loadingMessage = message;
  // Прошлое письмо могло ещё грузиться: `{#if !loadedBody}` тогда не меняется, и без
  // нового ключа следующее письмо не загружалось, а область оставалась пустой.
  // Сравнение вместо `{#key message}`: для объектов тот перезапускался бы при каждом изменении.
  $: if (message !== loadingMessage) {
    loadingMessage = message;
    loadAttempt++;
  }
  function retryLoad() {
    loadAttempt++;
  }

  const kMaxLoads = 3;

  async function loadMessageBody(): Promise<void> {
    let loading = message;
    // The account can become available between component creation and the
    // first body load. Resolve the mailbox mode immediately before loading so
    // sanitization and the first HTMLDisplay use the same setting.
    messageAccount = message?.folder?.account;
    modeSetting = getMessageContentRenderingSetting(messageAccount);
    mode = normalizeMessageContentRendering($modeSetting.value) as DisplayMode;
    message.loadExternalImages = mode == DisplayMode.HTMLWithExternal;
    // Тело могло сброситься, пока грузилось (сменился режим показа, пришёл новый HTML)
    for (let i = 0; i < kMaxLoads && !loading.loadedBody; i++) {
      await loading.loadBody();
    }
    if (!loading.loadedBody) {
      throw new Error($t`Could not load the text of this email`);
    }
  }

  function getSource(message: EMail): string {
    if (!message.mime) {
      return $t`Source not available`;
    }
    return new TextDecoder().decode($message.mime);
  }
</script>

<script lang="ts" context="module">
  export enum DisplayMode {
    HTML = "html",
    HTMLWithExternal = "with-external",
    Plaintext = "plaintext",
    Source = "source",
    Thread = "thread",
  }
</script>

<style>
  .message-body {
    min-width: 0;
    box-sizing: border-box;
    overflow-x: hidden;
    overflow-wrap: anywhere;
    background-color: var(--message-viewer-bg, var(--main-bg));
    color: var(--message-viewer-fg, var(--main-fg));
  }
  .body-loading {
    align-items: center;
    gap: 12px;
    padding: 32px 16px;
    opacity: 0;
    animation: body-loading-appear 200ms ease-out 400ms forwards;
  }
  @keyframes body-loading-appear {
    to {
      opacity: 0.75;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .body-loading {
      animation-duration: 1ms;
    }
  }
</style>
