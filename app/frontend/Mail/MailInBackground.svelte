<svelte:window on:url-mailto|capture={(event) => catchErrors(() => onMailto(event.url))} />

<script lang="ts">
  import { newMailListener } from "./NotifyNewMail";
  import { startResponseReminderWatcher } from "./ResponseReminderWatcher";
  import { startFollowUpWatcher } from "./FollowUp/followUpReminders";
  import { startSnoozeWatcher } from "./Snooze/snoozeWatcher";
  import { startReplyReminderWatcher } from "./ReplyReminder/replyReminderWatcher";
  import { startConnectionProblemNotifications } from "./connectionProblemNotice";
  import { startMailUnreadTracking } from "./mailUnreadCounts";
  import { startFavoriteFolderTracking } from "./LeftPane/favoriteFolders";
  import { mailApp } from "./MailJackdawApp";
  import { openFileInternally } from "../Files/open";
  import { bringAppToFront } from "../AppsBar/selectedApp";
  import { selectedAccount, selectedFolder } from "./Selected";
  import { LaunchArgGuard, waitForSentFolder } from "./mailtoLaunch";
  import { appGlobal } from "../../logic/app";
  import { catchErrors } from "../Util/error";
  import { assert, sleep, type URLString } from "../../logic/util/util";
  import { t } from "../../l10n/l10n";
  import { onMount } from "svelte";
  import { get } from "svelte/store";

  startFavoriteFolderTracking();

  onMount(() => {
    catchErrors(newMailListener);
    catchErrors(startResponseReminderWatcher);
    catchErrors(startFollowUpWatcher);
    catchErrors(startSnoozeWatcher);
    catchErrors(startReplyReminderWatcher);
    startConnectionProblemNotifications();
    startMailUnreadTracking();
  });

  $: emailAccounts = appGlobal.emailAccounts;
  $: startupArgs = $emailAccounts.hasItems ? appGlobal.remoteApp?.startupArgs : null;
  const urlGuard = new LaunchArgGuard();
  const fileGuard = new LaunchArgGuard();
  $: catchErrors(() => startupArgs?.url ? runURL($startupArgs.url) : urlGuard.reset());
  $: catchErrors(() => startupArgs?.file ? openFile($startupArgs.file) : fileGuard.reset());

  async function runURL(url: URLString) {
    if (!url || !urlGuard.take(url)) {
      return;
    }
    let urlObj = new URL(url);
    if (urlObj.protocol == "mailto:") {
      startupArgs.handled();
      await onMailto(url);
    }
  }

  async function onMailto(url: URLString) {
    // Как «Новое письмо» в меню: учётка выбранной папки, иначе первая
    let account = get(selectedAccount) ?? emailAccounts.first;
    assert(account, $t`Please set up an email account before sending mail`);
    await waitForSentFolder(account);
    let mail = account.newEMailFrom();
    mail.compose.populateFromMailtoURL(url);
    mailApp.writeMail(mail);
    bringAppToFront();
  }

  async function openFile(file: string) {
    if (file.endsWith(".eml") && fileGuard.take(file)) {
      startupArgs.handled();
      let mime = await appGlobal.remoteApp.readFile(file);

      await waitForStartup();
      await openFileInternally(mime, "message/rfc822");
      bringAppToFront();
    }
  }

  /** `AllFolders.newEMail()` needs the Sent folder of an account,
   * so wait until we read the folders. `$selectedFolder` tells us that we have them. */
  async function waitForStartup(): Promise<boolean> {
    if ($selectedFolder) {
      return false;
    }
    let counter = 0;
    while (!$selectedFolder && counter++ < 100) {
      await sleep(0.1);
    }
    return true;
  }
</script>
