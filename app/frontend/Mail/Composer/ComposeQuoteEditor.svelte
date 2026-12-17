<!-- Editable quoted thread — controlled text input preserves the original HTML; not TipTap. -->
<div
  bind:this={rootEl}
  class="compose-quote-html"
  contenteditable="true"
  {spellcheck}
  tabindex={0}
  role="textbox"
  aria-multiline="true"
  use:quoteEditable={{ html, onChange }}
  on:beforeinput={onBeforeInput}
  on:click={onClick}
  on:dblclick={onDoubleClick}
  on:touchend={onTouchEnd}
  on:keydown={onKeyDown}
/>

<script lang="ts">
  import { createEventDispatcher, onDestroy } from "svelte";
  import { openMailImageFromElement } from "../Message/openMailImage";
  import { catchErrors, showUserError } from "../../Util/error";
  import {
    applyQuoteCommand,
    captureQuoteSelection,
    readQuoteEditorStyle,
    type QuoteEditorCommand,
    type QuoteEditorStyle,
  } from "./quoteEditorCommands";
  import { applyQuoteTextInput } from "./quoteEditorInput";
  import { QuoteHistory } from "./quoteEditorHistory";
  import { QuoteImageResizer } from "./quoteImageResize";
  import { clearDarkColorMarks, composeEditorDark, htmlWithoutDarkColorMarks, markDarkColors } from "./composeDarkColors";

  /** Sanitized HTML (original message body or forward quote). */
  export let html: string;
  export let spellcheck = false;

  let rootEl: HTMLDivElement;
  let history: QuoteHistory | null = null;
  /** Идёт отмена или повтор: их событие input в историю не записывается. */
  let restoring = false;

  function undoRedo(redo: boolean): boolean {
    let changed = redo ? history?.redo() : history?.undo();
    if (changed) {
      restoring = true;
      rootEl.dispatchEvent(new Event("input", { bubbles: true }));
      restoring = false;
    }
    return !!changed;
  }

  const dispatch = createEventDispatcher<{ change: string }>();
  let resizer: QuoteImageResizer | null = null;
  function selectImage(img: HTMLImageElement) {
    resizer ??= new QuoteImageResizer(rootEl,
      () => history?.before("resizeImage"),
      () => rootEl.dispatchEvent(new Event("input", { bubbles: true })));
    resizer.select(img);
  }
  onDestroy(() => resizer?.hide());

  function onChange(bodyHtml: string) {
    dispatch("change", bodyHtml);
  }

  function onBeforeInput(event: InputEvent) {
    if (event.defaultPrevented || !rootEl) {
      return;
    }
    if (event.inputType == "historyUndo" || event.inputType == "historyRedo") {
      event.preventDefault();
      undoRedo(event.inputType == "historyRedo");
      return;
    }
    history?.before(event.inputType);
    if (!applyQuoteTextInput(rootEl, event)) {
      return;
    }
    event.preventDefault();
    rootEl.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** Return the native selection when it belongs to the quoted message. */
  export function captureSelection(): Range | null {
    return rootEl ? captureQuoteSelection(rootEl) : null;
  }

  /** Возвращает фактический стиль под текущим caret/выделением цитаты. */
  export function getCurrentStyle(range?: Range | null): QuoteEditorStyle | null {
    return rootEl ? readQuoteEditorStyle(rootEl, range) : null;
  }

  /** Apply formatting in the quote without moving the caret to the reply area. */
  export function applyCommand(
    command: QuoteEditorCommand,
    value?: string | null,
    range?: Range | null,
  ): boolean {
    if (!rootEl) {
      return false;
    }
    if (command == "undo" || command == "redo") {
      return undoRedo(command == "redo");
    }
    history?.before(command);
    return applyQuoteCommand(rootEl, command, value, range);
  }

  function openImage(img: HTMLImageElement) {
    catchErrors(async () => {
      try {
        await openMailImageFromElement(img);
      } catch (ex) {
        showUserError(ex);
      }
    });
  }

  function onDoubleClick(event: MouseEvent) {
    let img = (event.target as Element | null)?.closest("img");
    if (!img || !(img instanceof HTMLImageElement)) {
      return;
    }
    event.preventDefault();
    resizer?.hide();
    openImage(img);
  }

  function onClick(event: MouseEvent) {
    if (event.detail != 1) {
      return;
    }
    let img = (event.target as Element | null)?.closest("img");
    if (!img || !(img instanceof HTMLImageElement)) {
      return;
    }
    // Один клик выделяет картинку для изменения размера, просмотр открывает двойной
    event.preventDefault();
    selectImage(img);
  }

  let lastTouchEnd = 0;
  function onTouchEnd(event: TouchEvent) {
    let touch = event.changedTouches[0];
    if (!touch) {
      return;
    }
    let now = Date.now();
    if (now - lastTouchEnd > 350) {
      lastTouchEnd = now;
      return;
    }
    lastTouchEnd = 0;
    let img = (document.elementFromPoint(touch.clientX, touch.clientY) as Element | null)?.closest("img");
    if (!img || !(img instanceof HTMLImageElement)) {
      return;
    }
    event.preventDefault();
    openImage(img);
  }

  /** Keep Tab in the quote; do not focus-trap the compose window. */
  function onKeyDown(event: KeyboardEvent) {
    if (event.key == "Tab") {
      event.stopPropagation();
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      let redo = event.code == "KeyZ" && event.shiftKey || event.code == "KeyY" && event.ctrlKey;
      if (event.code == "KeyZ" || redo) {
        event.preventDefault();
        event.stopPropagation();
        undoRedo(redo);
      }
    }
  }

  type QuoteEditableParams = {
    html: string;
    onChange: (html: string) => void;
  };

  /** Пауза перед пересчётом цветов тёмной темы после правки цитаты. */
  const kDarkColorsRefreshDelay = 200;

  function quoteEditable(node: HTMLElement, params: QuoteEditableParams) {
    let lastHtml = "";
    let syncing = false;
    let dark = false;
    let darkRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    // Адаптированные цвета живут в отдельной таблице стилей рядом с цитатой,
    // поэтому HTML письма (черновик и отправка) остаётся исходным.
    let darkStyle = document.createElement("style");
    node.before(darkStyle);

    function refreshDarkColors() {
      if (darkRefreshTimer) {
        clearTimeout(darkRefreshTimer);
        darkRefreshTimer = null;
      }
      darkStyle.textContent = "";
      if (dark) {
        darkStyle.textContent = markDarkColors(node, ".compose-quote-html");
      } else {
        clearDarkColorMarks(node);
      }
    }

    function scheduleDarkColorsRefresh() {
      if (!dark) {
        return;
      }
      if (darkRefreshTimer) {
        clearTimeout(darkRefreshTimer);
      }
      darkRefreshTimer = setTimeout(refreshDarkColors, kDarkColorsRefreshDelay);
    }

    function setHtml(nextHtml: string) {
      syncing = true;
      node.innerHTML = nextHtml;
      lastHtml = nextHtml;
      syncing = false;
      history?.reset();
      refreshDarkColors();
    }

    function onInput() {
      if (syncing) {
        return;
      }
      if (!restoring) {
        history?.after();
      }
      lastHtml = htmlWithoutDarkColorMarks(node);
      params.onChange(lastHtml);
      scheduleDarkColorsRefresh();
    }

    function update(next: QuoteEditableParams) {
      params = next;
      if (next.html !== lastHtml && !node.contains(document.activeElement)) {
        setHtml(next.html);
      }
    }

    let unsubscribeDark = composeEditorDark.subscribe(value => {
      dark = value;
      refreshDarkColors();
    });
    history = new QuoteHistory(node);
    setHtml(params.html);
    node.addEventListener("input", onInput);

    return {
      update,
      destroy() {
        node.removeEventListener("input", onInput);
        unsubscribeDark();
        if (darkRefreshTimer) {
          clearTimeout(darkRefreshTimer);
        }
        darkStyle.remove();
      },
    };
  }
</script>

<style>
  .compose-quote-html {
    margin: 0;
    padding: 16px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    outline: none;
    overflow-x: hidden;
    overflow-wrap: anywhere;
    word-break: break-word;
    /* Тот же шрифт, что у текста письма выше: иначе строки в цитате крупнее своих */
    font-family:
      var(--compose-font-family,
        -apple-system, BlinkMacSystemFont,
        "Segoe UI", system-ui,
        "Helvetica Neue", Helvetica, Arial, sans-serif);
    line-height: 1.45;
    font-size: var(--compose-font-size, 16px);
    font-weight: 400;
    color: inherit;
    font-synthesis: none;
    text-rendering: auto;
    -webkit-font-smoothing: auto;
    -moz-osx-font-smoothing: auto;
    -webkit-text-size-adjust: 100%;
    user-select: text;
    cursor: text;
  }
  .compose-quote-html:focus-visible {
    outline: 2px solid var(--focus-ring, var(--accent));
    outline-offset: 2px;
    border-radius: 4px;
  }
  .compose-quote-html :global(table) {
    border-collapse: collapse;
    width: 100% !important;
    max-width: 100% !important;
    box-sizing: border-box;
  }
  .compose-quote-html :global(td),
  .compose-quote-html :global(th) {
    vertical-align: top;
    max-width: 100%;
    overflow-wrap: anywhere;
    word-break: break-word;
    white-space: normal !important;
  }
  .compose-quote-html :global(pre),
  .compose-quote-html :global(code) {
    max-width: 100%;
    white-space: pre-wrap !important;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  .compose-quote-html :global(hr) {
    border: none;
    border-top: 1px solid currentColor;
    margin: 8px 0;
    width: 100%;
    height: 0;
  }
  .compose-quote-html :global(a) {
    color: #0563c1;
    text-decoration: underline;
  }
  .compose-quote-html :global(blockquote) {
    border-inline-start: 3px solid #0078d4;
    padding-inline-start: 20px;
    margin-inline-start: 0;
  }
  /* Как в просмотре письма (content-body-dark.css): ссылки читаемые голубые. */
  :global(.editor-wrapper.is-dark) .compose-quote-html :global(a),
  :global(.editor-wrapper.is-dark) .compose-quote-html :global(a span),
  :global(.editor-wrapper.is-dark) .compose-quote-html :global(a font) {
    color: #6cb4ff !important;
  }
  :global(.editor-wrapper.is-dark) .compose-quote-html :global(blockquote) {
    border-inline-start-color: #6cb4ff;
  }
  .compose-quote-html :global(img) {
    max-width: 100%;
    height: auto;
    cursor: zoom-in;
  }
  .compose-quote-html :global(img[src=""]) {
    visibility: hidden;
    max-height: 0;
  }
  .compose-quote-html :global(img[src=""][data-jackdaw-image-src]) {
    visibility: visible;
    display: inline-block;
    min-width: 24px;
    min-height: 24px;
    max-height: none;
    border: 1px dashed var(--button-border, currentColor);
    background: var(--input-bg, transparent);
  }
  .compose-quote-html :global(footer.signature),
  .compose-quote-html :global(.signature) {
    margin-block-start: 1em;
  }
  .compose-quote-html :global(footer.signature) {
    line-height: 1;
  }
  .compose-quote-html :global(footer.signature p),
  .compose-quote-html :global(.signature p) {
    margin-block: 0;
  }
</style>
