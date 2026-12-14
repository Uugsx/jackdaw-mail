<ConfirmDialog bind:open {title} showCancel={false} confirmLabel={$t`Close`} on:cancel>
  <div class="releases">
    {#each releases as release}
      <section>
        <h3>
          {#if release.version}<span class="version">{release.version}</span>{/if}
          <span class="date">{formatDate(release.date)}</span>
        </h3>
        <ul>
          {#each release[lang] as item}
            <li>{item}</li>
          {/each}
        </ul>
      </section>
    {/each}
  </div>
</ConfirmDialog>

<script lang="ts">
  import { getDateTimeLocale, getUILocale, t } from "../../l10n/l10n";
  import type { Release } from "../../logic/WhatsNew/whatsNew";
  import ConfirmDialog from "./ConfirmDialog.svelte";

  export let open = false;
  export let title: string;
  export let releases: Release[] = [];

  $: lang = (getUILocale().startsWith("ru") ? "ru" : "en") as "ru" | "en";

  function formatDate(date: string): string {
    return new Date(`${date}T12:00:00`).toLocaleDateString(getDateTimeLocale(),
      { day: "numeric", month: "long", year: "numeric" });
  }
</script>

<style>
  .releases {
    max-height: min(56vh, 420px);
    overflow-y: auto;
  }
  section + section {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }
  h3 {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .date {
    font-weight: 400;
    color: color-mix(in srgb, var(--fg) 70%, transparent);
  }
  ul {
    margin: 8px 0 0;
    padding-inline-start: 18px;
  }
  li {
    line-height: 1.45;
    overflow-wrap: anywhere;
    user-select: text;
  }
  li + li {
    margin-top: 4px;
  }
</style>
