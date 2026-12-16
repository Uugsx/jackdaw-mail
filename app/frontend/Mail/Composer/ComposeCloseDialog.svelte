<div class="close-backdrop">
  <div
    class="close-dialog"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="compose-close-title"
    tabindex="-1"
    bind:this={dialogElement}
    on:keydown={onKeydown}>
    <h2 id="compose-close-title">
      {autosaved ? $t`Keep the draft of this message?` : savedBefore ? $t`Save the changes to this draft?` : $t`Save this message as a draft?`}
    </h2>
    <p>{autosaved
      ? $t`The draft was saved automatically. If you choose No, it will be deleted.`
      : savedBefore
      ? $t`If you choose No, the draft stays as it was saved last time.`
      : $t`If you choose No, the text of the message will be lost.`}</p>
    <div class="actions">
      <Button label={$t`Yes`} classes="filled" disabled={busy} onClick={() => onChoice("save")} />
      <Button label={$t`No`} disabled={busy} onClick={() => onChoice("discard")} />
      <Button label={$t`Cancel`} disabled={busy} onClick={() => onChoice("cancel")} />
    </div>
  </div>
</div>

<script lang="ts">
  import { onMount } from "svelte";
  import Button from "../../Shared/Button.svelte";
  import { t } from "../../../l10n/l10n";

  export let savedBefore = false;
  /** Черновик создан автосохранением, пользователь его ещё не сохранял */
  export let autosaved = false;
  export let busy = false;
  export let onChoice: (choice: "save" | "discard" | "cancel") => void;

  let dialogElement: HTMLElement;

  onMount(() => {
    let previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    // Кнопка по умолчанию — «Да», как в Outlook
    dialogElement.querySelector("button")?.focus();
    return () => {
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  });

  function onKeydown(event: KeyboardEvent) {
    // Горячие клавиши письма (Cmd+Enter — отправить) под диалогом не работают
    event.stopPropagation();
    if (event.key == "Escape") {
      event.preventDefault();
      if (!busy) {
        onChoice("cancel");
      }
    } else if (event.key == "Tab") {
      event.preventDefault();
      let buttons = [...dialogElement.querySelectorAll("button")];
      let index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next = (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  }
</script>

<style>
  .close-backdrop {
    position: fixed;
    inset: 0;
    z-index: 11001;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    padding: 24px;
    background: rgba(var(--shadow-color), 0.36);
  }
  .close-dialog {
    width: min(100%, 400px);
    box-sizing: border-box;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--border-radius);
    background: var(--main-bg);
    color: var(--main-fg);
    box-shadow: 0 14px 40px rgba(var(--shadow-color), 0.24);
  }
  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.3;
  }
  p {
    margin: 8px 0 0;
    font-size: 13px;
    line-height: 1.4;
    color: color-mix(in srgb, var(--main-fg) 72%, transparent);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 20px;
  }
</style>
