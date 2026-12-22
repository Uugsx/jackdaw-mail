<vbox class="keyboard-shortcuts-settings">
  <HeaderGroupBox>
    <hbox slot="header">
      {$t`All keyboard shortcuts`}
    </hbox>
    <hbox class="subtitle">
      {$t`Keys work as in Outlook. Letter keys without Ctrl or Cmd are ignored while you type. Press ? to open this list.`}
    </hbox>
    <vbox class="reference">
      {#each referenceSections as section (section.title)}
        <vbox class="reference-section">
          <h3 class="reference-title font-normal">{section.title}</h3>
          {#each section.items as item (item.label)}
            <hbox class="reference-row">
              <span class="reference-label">{item.label}</span>
              <hbox class="reference-keys">
                {#each shortcutKeysForPlatform(item, isMac) as keys, i}
                  {#if i > 0}<span class="reference-or">/</span>{/if}
                  <kbd class="reference-key">{keys}</kbd>
                {/each}
              </hbox>
            </hbox>
          {/each}
        </vbox>
      {/each}
    </vbox>
  </HeaderGroupBox>

  <HeaderGroupBox>
    <hbox slot="header">
      {$t`Keyboard shortcuts`}
    </hbox>
    <hbox class="subtitle">
      {$t`Assign your own key combinations to mail actions. Custom shortcuts work while Mail is active and are ignored while typing.`}
    </hbox>

    <label class="checkbox hover-target">
      <input type="checkbox" checked={hotkeysOnHovered} on:change={toggleHotkeysOnHovered} />
      <span>{$t`Shortcuts act on the message under the pointer`}</span>
    </label>
    <hbox class="hint font-small">{$t`On: a shortcut applies to the message under the mouse pointer. Off: only to the selected message or messages.`}</hbox>

    {#if captureActionId}
      <hbox class="capture-status" role="status" aria-live="polite">
        <span>{$t`Waiting for a key for`} <strong>{actionLabel(captureActionId)}</strong></span>
        <hbox flex />
        <Button
          label={$t`Cancel`}
          onClick={cancelCapture}
          classes="small plain"
          />
      </hbox>
    {/if}

    <vbox class="shortcut-list">
      {#each configurableKeyboardActions as action (action.id + ":" + shortcutRevision)}
        {@const assignedShortcut = getKeyboardShortcut(action.id)}
        <hbox class="shortcut-row">
          <hbox class="action-name">
            <span>{action.label}</span>
          </hbox>
          <hbox flex />
          {#if assignedShortcut}
            <kbd>{formatKeyboardShortcut(assignedShortcut)}</kbd>
          {:else if action.defaultShortcut}
            <span class="default-shortcut">{$t`Built-in: ${formatKeyboardShortcut(action.defaultShortcut)}`}</span>
          {:else}
            <span class="unassigned">{$t`Not assigned`}</span>
          {/if}
          <Button
            label={isCapturing(action.id) ? $t`Press a key…` : $t`Assign`}
            tooltip={$t`Assign a keyboard shortcut`}
            selected={isCapturing(action.id)}
            disabled={!!captureActionId && !isCapturing(action.id)}
            onClick={() => startCapture(action.id)}
            classes="small"
            />
          {#if assignedShortcut}
            <Button
              label={$t`Clear`}
              tooltip={$t`Remove this shortcut`}
              onClick={() => clearShortcut(action.id)}
              classes="small plain"
              />
          {/if}
        </hbox>
      {/each}
    </vbox>
  </HeaderGroupBox>

  {#if notice}
    <hbox class="notice" role="status" aria-live="polite">{notice}</hbox>
  {/if}
</vbox>

<svelte:window on:keydown={onCaptureKeydown} on:keyup={onCaptureKeyup} />

<script lang="ts">
  import HeaderGroupBox from "../../Shared/HeaderGroupBox.svelte";
  import Button from "../../Shared/Button.svelte";
  import { t } from "../../../l10n/l10n";
  import {
    assignKeyboardShortcut,
    clearKeyboardShortcut,
    formatKeyboardShortcut,
    getKeyboardShortcut,
    isModifierKey,
    isModifierOnlyKeyboardShortcut,
    isReservedKeyboardShortcut,
    keyboardShortcutFromEvent,
    keyboardShortcutsChanged,
    type KeyboardShortcut,
  } from "../../Keyboard/KeyboardShortcuts";
  import {
    configurableKeyboardActions,
    getConfigurableKeyboardAction,
    type ConfigurableKeyboardActionId,
  } from "../../Keyboard/KeyboardActions";
  import { hotkeysOnHoveredMessageSetting } from "../../Mail/hoveredMessage";
  import { findCategoryShortcut } from "../../Mail/CategoryShortcuts";
  import { shortcutKeysForPlatform, shortcutReference } from "../../Keyboard/shortcutReference";
  import { isMacPlatform } from "../../Mail/Message/messageZoom";

  const isMac = isMacPlatform();
  const referenceSections = shortcutReference();

  let captureActionId: ConfigurableKeyboardActionId | null = null;
  let pendingModifier: { code: string; key: string } | null = null;
  let notice = "";

  $: hotkeysOnHovered = $hotkeysOnHoveredMessageSetting.value !== false;

  function toggleHotkeysOnHovered(): void {
    $hotkeysOnHoveredMessageSetting.value = !hotkeysOnHovered;
  }

  $: shortcutRevision = $keyboardShortcutsChanged;

  function actionLabel(actionId: string): string {
    return getConfigurableKeyboardAction(actionId)?.label ?? actionId;
  }

  function isCapturing(actionId: ConfigurableKeyboardActionId): boolean {
    return captureActionId == actionId;
  }

  function startCapture(actionId: ConfigurableKeyboardActionId): void {
    captureActionId = actionId;
    pendingModifier = null;
    notice = "";
  }

  function cancelCapture(): void {
    captureActionId = null;
    pendingModifier = null;
  }

  function onCaptureKeydown(event: KeyboardEvent): void {
    if (!captureActionId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key == "Escape") {
      cancelCapture();
      return;
    }
    if (isModifierKey(event)) {
      pendingModifier = { code: event.code || event.key, key: event.key || event.code };
      return;
    }
    const shortcut = keyboardShortcutFromEvent(event);
    if (shortcut) {
      saveCapturedShortcut(shortcut);
    }
  }

  function onCaptureKeyup(event: KeyboardEvent): void {
    if (!captureActionId || !pendingModifier || !isModifierKey(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.code != pendingModifier.code && event.key != pendingModifier.key) {
      return;
    }
    const shortcut = keyboardShortcutFromEvent(event);
    if (shortcut) {
      saveCapturedShortcut(shortcut);
    }
  }

  function saveCapturedShortcut(shortcut: KeyboardShortcut): void {
    if (!captureActionId) {
      return;
    }
    if (isModifierOnlyKeyboardShortcut(shortcut)) {
      notice = $t`Choose a key together with an optional modifier.`;
      pendingModifier = null;
      return;
    }
    if (isReservedKeyboardShortcut(shortcut)) {
      notice = $t`This shortcut is reserved by the system or application menu. Choose another one.`;
      pendingModifier = null;
      return;
    }
    if (findCategoryShortcut(shortcut)) {
      notice = $t`This shortcut is already assigned to a category. Choose another one.`;
      pendingModifier = null;
      return;
    }
    const actionId = captureActionId;
    const displaced = assignKeyboardShortcut(actionId, shortcut);
    notice = displaced
      ? $t`The shortcut was moved from ${actionLabel(displaced)}.`
      : $t`Assigned ${formatKeyboardShortcut(shortcut)} to ${actionLabel(actionId)}.`;
    cancelCapture();
  }

  function clearShortcut(actionId: ConfigurableKeyboardActionId): void {
    clearKeyboardShortcut(actionId);
    notice = $t`Shortcut cleared for ${actionLabel(actionId)}.`;
  }
</script>

<style>
  .keyboard-shortcuts-settings {
    max-width: 56em;
  }
  .hover-target {
    align-items: center;
    gap: 8px;
  }
  .hint {
    margin-block: 4px 12px;
    opacity: 0.75;
  }
  .subtitle {
    margin-block-end: 12px;
  }
  .capture-status,
  .notice {
    align-items: center;
    gap: 8px;
    margin-block-end: 12px;
    padding: 8px 10px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--selected-bg) 45%, transparent);
  }
  .shortcut-list {
    gap: 4px;
  }
  .shortcut-row {
    min-height: 32px;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 4px 0;
  }
  .action-name {
    flex: 1 1 16em;
    min-width: 16em;
    max-width: 100%;
  }
  kbd,
  .default-shortcut,
  .unassigned {
    min-width: 8em;
    padding: 3px 7px;
    text-align: center;
    white-space: nowrap;
  }
  kbd {
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--main-bg);
    color: var(--main-fg);
    font: inherit;
    font-size: 0.9em;
  }
  .default-shortcut,
  .unassigned {
    opacity: 0.65;
  }
  .reference {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(22em, 1fr));
    gap: 16px 32px;
  }
  .reference-title {
    margin: 0 0 4px 0;
    font-weight: 600;
  }
  .reference-row {
    min-height: 28px;
    align-items: center;
    gap: 12px;
    border-block-end: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
  }
  .reference-label {
    flex: 1 1 auto;
  }
  .reference-keys {
    flex: 0 0 auto;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  kbd.reference-key {
    min-width: 0;
    padding: 1px 6px;
  }
  .reference-or {
    opacity: 0.5;
  }
  .shortcut-row :global(button) {
    white-space: nowrap;
  }
</style>
