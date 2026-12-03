{#if style == "pencil"}
  <!-- «Карандаш»: лёгкая неровность линий значков, как от руки (pencil.css) -->
  <svg class="pencil-filter" width="0" height="0" aria-hidden="true" focusable="false">
    <filter id="jd-pencil" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="0.6" numOctaves="1" seed="7" result="grain" />
      <feDisplacementMap in="SourceGraphic" in2="grain" scale="0.9" xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </svg>
{/if}

<script lang="ts">
  import type { InterfaceStyle } from "../Settings/Global/ledgerStyle";

  export let style: InterfaceStyle;
</script>

<style>
  .pencil-filter {
    position: absolute;
    pointer-events: none;
  }
</style>
