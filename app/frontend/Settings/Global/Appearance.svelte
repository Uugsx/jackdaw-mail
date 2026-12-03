<vbox class="appearance">
  <HeaderGroupBox>
    <hbox slot="header">{$t`Appearance`}</hbox>
    <ThemeSwitcher />
  </HeaderGroupBox>

  <HeaderGroupBox>
    <hbox slot="header">{$t`Colors`}</hbox>
    <AppThemeColors />
  </HeaderGroupBox>

  <HeaderGroupBox classes="density-group">
    <hbox slot="header">{$t`Interface density`}</hbox>
    <vbox class="density-setting">
      <hbox class="density-options" role="group" aria-label={$t`Interface density`}>
        <button
          type="button"
          class:active={uiDensity == "extra-compact"}
          aria-pressed={uiDensity == "extra-compact"}
          on:click={() => setDensity("extra-compact")}
          >{$t`Extra compact`}</button>
        <button
          type="button"
          class:active={uiDensity == "compact"}
          aria-pressed={uiDensity == "compact"}
          on:click={() => setDensity("compact")}
          >{$t`Compact`}</button>
        <button
          type="button"
          class:active={uiDensity == "normal"}
          aria-pressed={uiDensity == "normal"}
          on:click={() => setDensity("normal")}
          >{$t`Normal`}</button>
        <button
          type="button"
          class:active={uiDensity == "large"}
          aria-pressed={uiDensity == "large"}
          on:click={() => setDensity("large")}
          >{$t`Large`}</button>
      </hbox>
      <hbox class="density-hint font-small">{$t`Changes text size, spacing and message header density`}</hbox>
    </vbox>
  </HeaderGroupBox>

  <HeaderGroupBox classes="density-group">
    <hbox slot="header">{$t`Interface style`}</hbox>
    <vbox class="density-setting">
      <hbox class="density-options" role="group" aria-label={$t`Interface style`}>
        <button
          type="button"
          class:active={interfaceStyle == "classic"}
          aria-pressed={interfaceStyle == "classic"}
          on:click={() => setInterfaceStyle("classic")}
          >{$t`Classic *=> Interface style`}</button>
        <button
          type="button"
          class:active={interfaceStyle == "ledger"}
          aria-pressed={interfaceStyle == "ledger"}
          on:click={() => setInterfaceStyle("ledger")}
          >{$t`Ledger *=> Interface style`}</button>
        <button
          type="button"
          class:active={interfaceStyle == "pencil"}
          aria-pressed={interfaceStyle == "pencil"}
          on:click={() => setInterfaceStyle("pencil")}
          >{$t`Pencil *=> Interface style`}</button>
      </hbox>
      {#if interfaceStyle == "pencil"}
        <hbox class="density-hint font-small">{$t`Pencil: notebook paper, ink-blue accent, serif headings and thin hand-drawn icons. Works with every theme`}</hbox>
      {:else if interfaceStyle == "ledger"}
        <hbox class="density-hint font-small">{$t`Ledger: one solid surface, IBM Plex fonts and a single accent color. Works with every theme`}</hbox>
      {/if}
    </vbox>
  </HeaderGroupBox>

  <HeaderGroupBox>
    <hbox slot="header">{$t`Liquid Glass`}</hbox>
    <vbox class="density-setting">
      <label class="checkbox-row">
        <Checkbox bind:checked={liquidGlassSetting.value} />
        {$t`Translucent glass surfaces with blur`}
      </label>
      <hbox class="density-hint font-small">{$t`Applies to side panels, toolbars and menus. Falls back to the regular look when the system reduces transparency`}</hbox>
    </vbox>
  </HeaderGroupBox>

  <HeaderGroupBox>
    <hbox slot="header">{$t`Language`}</hbox>
    <hbox class="wrap">
      <vbox class="setting language">
        <hbox class="subheader">{$t`App *=> Software application`}</hbox>
        <hbox class="dropdown">
          <LanguageDropDown bind:language on:change={() => catchErrors(onChangedLanguage)} />
        </hbox>
        {#if language != getUILocalePref()}
          <Button
            label={$t`Save and restart`}
            icon={RestartIcon}
            onClick={onSaveLanguage}
            classes="restart"
            />
        {/if}
      </vbox>
      <vbox class="setting date-format">
        <hbox class="subheader">{$t`Date and time format`}</hbox>
        <hbox class="dropdown">
          <LanguageDropDown bind:language={dateTimeFormat} on:change={() => catchErrors(onSaveDateTimeFormat)} />
        </hbox>
        <hbox class="sample">
          {sampleDate.toLocaleString(dateTimeFormatDisplayed, { year: "numeric", month: "2-digit", day: "2-digit" })}
        </hbox>
        <hbox class="sample">
          {sampleDate.toLocaleString(dateTimeFormatDisplayed, { dateStyle: "long" })}
        </hbox>
        <hbox class="sample">
          {sampleDate.toLocaleString(dateTimeFormatDisplayed, { hour: "numeric", minute: "numeric" })}
        </hbox>
      </vbox>
    </hbox>
  </HeaderGroupBox>

  <TimeZoneSetting />

  {#if !appGlobal.isMobile && !webMail}
  <HeaderGroupBox>
    <hbox slot="header">{$t`Side panel`}</hbox>
    <label class="checkbox-row">
      <Checkbox bind:checked={widgetsEnabledSetting.value} />
      {$t`Show website and calendar widgets on the right`}
    </label>
  </HeaderGroupBox>
  {/if}
</vbox>

<script lang="ts">
  import { getUILocale, getUILocalePref, getDateTimeLocale, getDateTimeLocalePref, saveDateTimeLocale, saveUILocale, loadUILocale, t } from "../../../l10n/l10n";
  import { appGlobal } from "../../../logic/app";
  import ThemeSwitcher from "./ThemeSwitcher.svelte";
  import AppThemeColors from "./AppThemeColors.svelte";
  import LanguageDropDown from "./LanguageDropDown.svelte";
  import TimeZoneSetting from "./TimeZoneSetting.svelte";
  import HeaderGroupBox from "../../Shared/HeaderGroupBox.svelte";
  import Button from "../../Shared/Button.svelte";
  import Checkbox from "../../Shared/Checkbox.svelte";
  import RestartIcon from "lucide-svelte/icons/rotate-ccw";
  import { catchErrors } from "../../Util/error";
  import { widgetsEnabled } from "../../Widgets/widgetState";
  import { webMail } from "../../../logic/build";
  import { liquidGlassSetting } from "./liquidGlass";
  import { interfaceStyleSetting, normalizeInterfaceStyle, type InterfaceStyle } from "./ledgerStyle";
  import { normalizeUIDensity, uiDensitySetting, type UIDensity } from "./uiDensity";

  let language = getUILocalePref();
  let dateTimeFormat = getDateTimeLocalePref();
  let dateTimeFormatDisplayed = getDateTimeLocale();
  const sampleDate = new Date(new Date().getFullYear() + 1, 0, 20, 13, 0, 0);
  let widgetsEnabledSetting = widgetsEnabled;
  $: uiDensity = normalizeUIDensity($uiDensitySetting.value);

  function setDensity(density: UIDensity): void {
    uiDensitySetting.value = density;
  }

  $: interfaceStyle = normalizeInterfaceStyle($interfaceStyleSetting.value);

  function setInterfaceStyle(style: InterfaceStyle): void {
    interfaceStyleSetting.value = style;
  }

  async function onSaveLanguage() {
    saveUILocale(language);
    await loadUILocale(getUILocale());
    await onSaveDateTimeFormat();
    await appGlobal.remoteApp.restartApp(); // unfortunately needed for the strings in ts modules
  }

  async function onChangedLanguage() {
    dateTimeFormat = language;
  }

  async function onSaveDateTimeFormat() {
    saveDateTimeLocale(dateTimeFormat);
    dateTimeFormatDisplayed = getDateTimeLocale();
  }
</script>

<style>
  .wrap {
    flex-wrap: wrap;
    margin-block-end: -16px;
  }
  .setting {
    margin-inline-end: 32px;
    margin-block-end: 24px;
  }
  .subheader {
    font-weight: 500;
    margin-block-end: 6px;
  }
  .dropdown {
    /* Без отрицательного сдвига: рамка списка у края группы обрезалась слева */
    margin-block-end: 8px;
  }
  .language .dropdown {
    margin-block-end: 24px;
  }
  .appearance :global(.theme svg) {
    width: 32px;
    height: 32px;
  }
  .appearance :global(.restart) {
    margin-inline-start: 24px;
  }
  .checkbox-row {
    align-items: center;
    gap: 8px;
    cursor: default;
  }
  .density-setting {
    gap: 8px;
  }
  .density-options {
    width: fit-content;
    max-width: 100%;
    flex-wrap: wrap;
    padding: 3px;
    gap: 2px;
    border-radius: 10px;
    background-color: color-mix(in srgb, var(--border) 24%, transparent);
  }
  .density-options button {
    min-width: 88px;
    padding: 7px 12px;
    border: 0;
    border-radius: 8px;
    background-color: transparent;
    color: color-mix(in srgb, var(--main-fg) 68%, transparent);
    font: inherit;
    font-size: 13px;
    white-space: normal;
    cursor: pointer;
    transition:
      background-color 160ms ease,
      color 160ms ease,
      transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .density-options button:hover {
    background-color: var(--hover-bg);
    color: var(--hover-fg);
  }
  .density-options button:active {
    transform: scale(0.98);
  }
  .density-options button.active {
    background-color: var(--main-bg);
    color: var(--main-fg);
    box-shadow: 0 1px 4px rgba(var(--shadow-color), 0.12);
  }
  .density-options button:focus-visible {
    outline: 2px solid var(--input-focus);
    outline-offset: 1px;
  }
  .density-hint {
    color: color-mix(in srgb, var(--main-fg) 62%, transparent);
  }
  @media (prefers-reduced-motion: reduce) {
    .density-options button {
      transition: background-color 160ms ease, color 160ms ease;
    }
    .density-options button:active {
      transform: none;
    }
  }
</style>
