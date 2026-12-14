{#if method}
  <hbox class="unsubscribe font-small">
    <Button
      label={done ? $t`Unsubscribe request sent` : $t`Unsubscribe`}
      classes="small unsubscribe-button"
      plain
      disabled={done}
      onClick={onUnsubscribe} />
  </hbox>
{/if}

<script lang="ts">
  import type { EMail } from "../../../logic/Mail/EMail";
  import { readReceiptSender } from "../../../logic/Mail/ReadReceipt/ReadReceipt";
  import { getUnsubscribeMethod, isUnsubscribed, unsubscribe } from "../../../logic/Mail/Unsubscribe/unsubscribe";
  import type { UnsubscribeMethod } from "../../../logic/Mail/Unsubscribe/headers";
  import { askConfirm } from "../../Shared/askConfirm";
  import Button from "../../Shared/Button.svelte";
  import { t } from "../../../l10n/l10n";

  export let message: EMail;

  let method: UnsubscribeMethod | null = null;
  let done = false;
  let shownFor: EMail | null = null;

  // Следим за письмом целиком: пометка «спам» или перенос убирают кнопку
  $: $message, refresh(message);
  function refresh(current: EMail) {
    if (shownFor != current) {
      shownFor = current;
      method = null;
      done = isUnsubscribed(current);
    }
    getUnsubscribeMethod(current)
      .then(found => {
        if (current == message) {
          method = found;
        }
      })
      // Письмо не скачалось: эту же ошибку уже показывает тело письма
      .catch(console.warn);
  }

  async function onUnsubscribe() {
    let email = message;
    let chosen = method;
    let confirmed = await askConfirm({
      title: $t`Unsubscribe from this mailing list?`,
      message: confirmText(email, chosen),
      confirmLabel: chosen.kind == "browser" ? $t`Open page` : $t`Unsubscribe`,
    });
    if (!confirmed) {
      return;
    }
    await unsubscribe(email, chosen);
    if (email == message) {
      done = isUnsubscribed(email);
    }
  }

  function confirmText(email: EMail, chosen: UnsubscribeMethod): string {
    if (chosen.kind == "mailto") {
      let from = readReceiptSender(email, email.folder.account).emailAddress;
      return $t`An email will be sent from ${from} to ${chosen.address}.`;
    }
    return chosen.kind == "oneClick"
      ? $t`A request will be sent to ${chosen.host}.`
      : $t`The page at ${chosen.host} will open in your browser.`;
  }
</script>

<style>
  .unsubscribe {
    flex: 0 0 auto;
    align-items: center;
    margin-inline-start: 8px;
    white-space: nowrap;
  }
  .unsubscribe :global(button) {
    height: 22px;
    min-height: 0;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    font-weight: normal;
  }
</style>
