<Splitter name="files-list" initialRightRatio={4}>
  <vbox class="left-pane" slot="left">
    <LeftPane bind:listFiles bind:listDirs bind:activeTab={$selectedLeftTab} />
  </vbox>
  <Splitter name="right-pane"
    initialRightRatio={0.25} rightMinWidth={200}
    rightFixedWidth={$isRightSidebarExpanded ? null : 40}
    slot="right">
    <vbox class="main-pane" slot="left">
      {#if $viewFile}
        {#if $fileViewer}
          <WebAppRunner app={$fileViewer} />
        {:else}
          <FileViewer file={$viewFile} />
        {/if}
      {:else if listFiles}
        {#if $selectedFolder}
          <FilesHeader dir={$selectedFolder} />
        {/if}
        {#if view == "table"}
          <FilesList files={listFiles} dirs={listDirs} />
        {:else if view == "gallery"}
          <Gallery bind:files={listFiles} bind:dirs={listDirs} />
        {/if}
      {/if}
    </vbox>
    <vbox class="right-side-pane" slot="right">
      {#if $selectedFile instanceof File}
        {#if $isRightSidebarExpanded}
          <FileRightPane file={$selectedFile} />
        {:else if $viewFile}
          <FileThinRightPane file={$viewFile} />
        {/if}
      {:else if $selectedFile instanceof Directory}
        <DirectoryRightPane dir={$selectedFile} />
      {/if}
    </vbox>
  </Splitter>
</Splitter>

<svelte:window on:keydown={event => catchErrors(() => onSelectedFileKey(event))} />

<script lang="ts">
  import { File } from "../../logic/Files/File";
  import { Directory } from "../../logic/Files/Directory";
  import { getLocalStorage } from "../Util/LocalStorage";
  import { selectedFile, selectedFolder, selectedLeftTab, viewFile, fileViewer, isRightSidebarExpanded } from "./selected";
  import LeftPane from "./LeftPane/LeftPane.svelte";
  import FilesList from "./FilesList/FilesList.svelte";
  import Gallery from "./Gallery/Gallery.svelte";
  import FilesHeader from "./MainPane/FilesHeader.svelte";
  import WebAppRunner from "../WebApps/Runner/WebAppRunner.svelte";
  import FileViewer from "./FileViewer.svelte";
  import FileThinRightPane from "./RightSidePane/FileThinRightPane.svelte";
  import FileRightPane from "./RightSidePane/FileRightPane.svelte";
  import DirectoryRightPane from "./RightSidePane/DirectoryRightPane.svelte";
  import Splitter from "../Shared/Splitter.svelte";
  import type { Collection } from "svelte-collections";
  import { catchErrors } from "../Util/error";
  import { selectedApp } from "../AppsBar/selectedApp";
  import { filesApp } from "./FilesJackdawApp";
  import { copyFileToClipboard, deleteFileWithConfirm } from "./fileActions";
  import { hasTextSelection, isControlTarget, isOverlayOpen, isTypingTarget, objectKeyCommand } from "../Keyboard/objectKeys";

  /** The list of files to show on the right pane */
  let listFiles: Collection<File>;
  /** The list of folders to show on the right pane.
   * Must be in the same logical list (e.g. container) as `listFiles`. */
  let listDirs: Collection<Directory>;

  let viewSetting = getLocalStorage("files.view", "table");
  $: view = $viewSetting.value;

  $: listDirs && catchErrors(ls)
  async function ls() {
    await Promise.allSettled(listDirs.contents.map(dir =>
      dir.listContents()));
  }

  $: $isRightSidebarExpanded = !$viewFile;
  $: console.log("isRightSidebarExpanded", $isRightSidebarExpanded, "view file", $viewFile);

  /** Клавиши выбранного файла, как в Outlook и Finder: Cmd/Ctrl+C копирует файл, Delete удаляет с подтверждением */
  async function onSelectedFileKey(event: KeyboardEvent) {
    let file = $selectedFile;
    if (!file || event.defaultPrevented || $selectedApp?.id != filesApp.id || isTypingTarget(event.target) ||
        isOverlayOpen(event.target) || hasTextSelection()) {
      return;
    }
    let command = objectKeyCommand(event);
    if (command == "delete" && isControlTarget(event.target)) {
      return;
    }
    if (command == "copy") {
      event.preventDefault();
      event.stopPropagation();
      await copyFileToClipboard(file);
    } else if (command == "delete") {
      event.preventDefault();
      event.stopPropagation();
      await deleteFileWithConfirm(file);
    }
  }

  // Close FileViewer when selecting another dir or file
  $: $selectedFile, closeViewer();
  $: $selectedFolder, closeViewer();
  function closeViewer() {
    $viewFile = null;
    $fileViewer = null;
  }
</script>

<style>
  .main-pane {
    background-color: var(--main-bg);
    color: var(--main-fg);
  }
</style>
