<MessageBody message={$current} />

<script lang="ts">
  import MessageBody from "../../../../frontend/Mail/Message/MessageBody.svelte";
  import type { Writable } from "svelte/store";

  export let current: Writable<any>;
</script>
