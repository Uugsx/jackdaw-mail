<ButtonMenu>
  {#if canPreviewAttachment(attachment)}
    <MenuItem
      onClick={preview}
      label={$t`Preview`}
      tooltip={$t`Show the file here, without another app`}
      icon={PreviewIcon} />
  {/if}
  <MenuItem
    onClick={openExternal}
    label={$t`Open in external app`}
    tooltip={$t`Open in external application`}
    icon={OpenIcon} />
  <MenuItem
    onClick={openFolder}
    label={$t`Open folder`}
    tooltip={$t`Open containing folder`}
    icon={FolderIcon} />
  <MenuItem
    onClick={saveFile}
    label={$t`Save as`}
    tooltip={$t`Save in a folder on your computer`}
    icon={SaveIcon} />
  <MenuItem
    onClick={copy}
    label={$t`Copy`}
    tooltip={$t`Copy to the clipboard`}
    icon={CopyIcon} />
  <!--
  <MenuItem
    onClick={deleteIt}
    label=$t`Delete this attachment`
    tooltip=$t`Delete`
    icon={DeleteIcon} />
  -->
</ButtonMenu>

<script lang="ts">
  import type { Attachment } from "../../../logic/Abstract/Attachment";
  import ButtonMenu from "../../Shared/Menu/ButtonMenu.svelte";
  import MenuItem from "../../Shared/Menu/MenuItem.svelte";
  import OpenIcon from "lucide-svelte/icons/external-link";
  import FolderIcon from "lucide-svelte/icons/folder";
  import SaveIcon from "lucide-svelte/icons/save";
  import CopyIcon from "lucide-svelte/icons/copy";
  import PreviewIcon from "lucide-svelte/icons/eye";
  import { canPreviewAttachment, previewAttachment } from "../Attachments/attachmentPreview";
  import DeleteIcon from "lucide-svelte/icons/trash-2";
  import { t } from "../../../l10n/l10n";

  export let attachment: Attachment;

  async function openExternal() {
    await attachment.openOSApp();
  }
  async function preview() {
    await previewAttachment(attachment);
  }
  async function openFolder() {
    await attachment.openOSFolder();
  }
  async function saveFile() {
    await attachment.saveFile();
  }
  async function copy() {
    await attachment.copyToClipboard();
  }
  async function deleteIt() {
    await attachment.deleteFile();
  }
</script>
