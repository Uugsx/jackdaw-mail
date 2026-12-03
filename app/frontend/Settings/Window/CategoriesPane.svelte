<vbox flex class="settings-categories-pane">
  <Scroll>
    {#each $categories.each as category}
      <CategoryItem {category} />
    {/each}
  </Scroll>
</vbox>

<script lang="ts">
  import type { SettingsCategory } from "../SettingsCategory";
  import CategoryItem from "./CategoryItem.svelte";
  import Scroll from "../../Shared/Scroll.svelte";
  import type { Collection } from "svelte-collections";

  /* Which apps to show on the app bar
   * in */
  export let categories: Collection<SettingsCategory>;
</script>

<style>
  .settings-categories-pane {
    background-color: var(--leftbar-bg);
    color: var(--leftbar-fg);
    /* Границу даёт полоса разделителя (как в почте); тень поверх неё делала линию грязной */
    padding-block-start: 24px;
    z-index: 4;
  }
</style>
