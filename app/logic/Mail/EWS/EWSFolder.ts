import { ExchangeFolder } from "./ExchangeFolder";
import { MessageFlagsPidTag, IconIndexPidTag } from "./ExchangeEMail";
import { SpecialFolder, type MailTransferProgressCallback } from "../Folder";
import type { EMail } from "../EMail";
import { getSharedPersons, ExchangePermission } from "./ExchangePermission";
import { EWSEMail } from "./EWSEMail";
import type { EWSAccount } from "./EWSAccount";
import { EWSCreateItemRequest } from "./Request/EWSCreateItemRequest";
import { EWSItemError } from "./EWSError";
import type { EMailCollection } from "../Store/EMailCollection";
import { CreateMIME } from "../SMTP/CreateMIME";
import type { PersonUID } from "../../Abstract/PersonUID";
import { sanitize } from "../../../../lib/util/sanitizeDatatypes";
import { assert, base64ToUint8Array, blobToBase64, ensureArray } from "../../util/util";
import { ArrayColl, type Collection } from "svelte-collections";
import { trackMailSync } from "../mailSyncStatus";

export const kMaxCount = 50;
/** Сколько раз подряд повторять страницу дельты с незагруженными заголовками. */
const kDeltaHeaderRetryLimit = 3;

export class EWSFolder extends ExchangeFolder {
  declare account: EWSAccount;
  declare readonly messages: EMailCollection<EWSEMail>;
  declare readonly subFolders: ArrayColl<EWSFolder>;
  declare readonly deletions: Set<string>;

  newEMail(): EWSEMail {
    return new EWSEMail(this);
  }

  fromXML(xmljs: any, archiveMailbox = false) {
    this.id = sanitize.nonemptystring(xmljs.FolderId.Id);
    this.name = sanitize.nonemptylabel(xmljs.DisplayName);
    this.countTotal = sanitize.integer(xmljs.TotalCount);
    this.countUnread = sanitize.integer(xmljs.UnreadCount);
    this.isArchiveMailbox = archiveMailbox;
    this.isArchiveMailboxRoot = false;
    this.specialFolder = SpecialFolder.Normal;
    switch (xmljs.DistinguishedFolderId) { // allowed to be null
    case "inbox":
      this.specialFolder = SpecialFolder.Inbox;
      break;
    case "drafts":
      this.specialFolder = SpecialFolder.Drafts;
      break;
    case "sentitems":
      this.specialFolder = SpecialFolder.Sent;
      break;
    case "junkemail":
      this.specialFolder = SpecialFolder.Spam;
      break;
    case "deleteditems":
      this.specialFolder = SpecialFolder.Trash;
      break;
    case "archive":
    case "archivemsgfolderroot":
    case "archiveinbox":
      if (!archiveMailbox) {
        this.specialFolder = SpecialFolder.Archive;
      }
      break;
    //case "outbox":
    }
  }

  async listMessages(): Promise<Collection<EWSEMail>> {
    await this.readFolder();
    return await this.updateChangedMessages();
  }

  /** Uses the sync state to get just the messages that changed since last time.
   * Assumes previously known messages have already been loaded from the DB.
   * @returns the new messages (not yet downloaded) */
  async updateChangedMessages(): Promise<ArrayColl<EWSEMail>> {
    let lock = await this.listMessagesLock.lock();
    try {
      let isNewMail = !!this.syncState; // no sync state returns the entire folder
      let sync = {
        m$SyncFolderItems: {
          m$ItemShape: {
            t$BaseShape: "IdOnly",
            t$AdditionalProperties: {
              t$FieldURI: [{
                FieldURI: "message:IsRead",
              }, {
                FieldURI: "item:IsDraft",
              }, {
                FieldURI: "item:Categories",
              }, {
                FieldURI: "item:Flag",
              }, {
                FieldURI: "item:Importance",
              }],
              t$ExtendedFieldURI: {
                PropertyTag: IconIndexPidTag,
                PropertyType: "Integer",
              },
            },
          },
          m$SyncFolderId: {
            t$FolderId: {
              Id: this.id,
            },
          },
          m$SyncState: this.syncState,
          m$MaxChangesReturned: kMaxCount,
        }
      };
      let newMsgs = new ArrayColl<EWSEMail>();
      let result: any = { IncludesLastItemInRange: "false" };
      while (result.IncludesLastItemInRange === "false") {
        try {
          result = await this.account.callEWS(sync);
        } catch (ex) {
          if (ex.error?.ResponseCode == 'ErrorInvalidSyncStateData') {
            this.syncState = null;
            isNewMail = false;
            await this.storage.saveFolder(this);
            sync.m$SyncFolderItems.m$SyncState = null;
            result = await this.account.callEWS(sync);
          } else {
            throw ex;
          }
        }
        let newMessageIDs = (await Promise.all([
          this.forEachSyncChange(result.Changes.ReadFlagChange, this.processSyncReadFlagChange, true),
          this.forEachSyncChange(result.Changes.Update, this.processSyncUpdate, false),
          this.forEachSyncChange(result.Changes.Create, this.processSyncUpdate, false),
        ])).flat();
        let newMsgsInIteration = await this.getNewMessageHeaders(newMessageIDs);
        for (let msg of newMsgsInIteration) {
          msg.isNewArrived = isNewMail;
        }
        this.messages.addAll(newMsgsInIteration);
        newMsgs.addAll(newMsgsInIteration);
        await this.forEachSyncChange(result.Changes.Delete, this.processSyncDelete, true);
        let unresolved = newMessageIDs.filter(itemID =>
          !this.deletions.has(itemID.Id) && !this.getEmailByItemID(itemID.Id));
        if (unresolved.length && this.shouldHoldDeltaToken(this.syncState)) {
          // GetItem вернул не все заголовки (ошибки он глотает). Новый токен
          // навсегда потерял бы эти письма, поэтому повторим страницу позже.
          return newMsgs;
        }
        this.deltaHeaderRetryState = null;
        this.deltaHeaderRetryCount = 0;
        this.syncState = sync.m$SyncFolderItems.m$SyncState = sanitize.nonemptystring(result.SyncState);
        await this.storage.saveFolder(this);
      }
      return newMsgs;
    } finally {
      lock.release();
    }
  }

  /** Токен, на котором GetItem вернул не все заголовки, и число повторов на нём. */
  protected deltaHeaderRetryState: string | null = null;
  protected deltaHeaderRetryCount = 0;

  /** Повторять страницу с тем же токеном не бесконечно: письмо, которое
   * сервер не отдаёт никогда, не должно остановить доставку новой почты. */
  protected shouldHoldDeltaToken(syncState: string | number | null): boolean {
    let key = String(syncState ?? "");
    if (this.deltaHeaderRetryState !== key) {
      this.deltaHeaderRetryState = key;
      this.deltaHeaderRetryCount = 0;
    }
    this.deltaHeaderRetryCount++;
    return this.deltaHeaderRetryCount <= kDeltaHeaderRetryLimit;
  }

  protected async forEachSyncChange(changes: any[], eachCallback: (email: EWSEMail, change: any) => Promise<void>, isDirectList: boolean): Promise<any[]> {
    let newEMails: any[] = [];
    for (let change of ensureArray(changes)) {
      if (!isDirectList) {
        change = getEWSItem(change);
      }
      let id = sanitize.nonemptystring(change.ItemId.Id);
      if (this.deletions.has(id)) {
        continue;
      }
      let email = this.getEmailByItemID(id);
      if (email) {
        await eachCallback.call(this, email, change);
      } else {
        newEMails.push(change.ItemId);
      }
    }
    return newEMails;
  }

  protected async processSyncReadFlagChange(email: EWSEMail, change: any) {
    email.isRead = sanitize.boolean(change.IsRead, false);
    await email.saveWritablePropsLocally();
  }

  protected async processSyncUpdate(email: EWSEMail, update: any) {
    email.setFlags(update);
    await email.saveWritablePropsLocally();
  }

  protected async processSyncDelete(email: EWSEMail) {
    await email.deleteMessageLocally();
  }

  /** Lists all messages starting from scratch, ignoring the sync state.
   * If you don't want this, then clear the sync state and update changes.
   * Assumes previously known messages have already been loaded from the DB.
   * @returns the new messages */
  async listAllMessages(): Promise<ArrayColl<EWSEMail>> {
    let lock = await this.listMessagesLock.lock();
    try {
      let allMsgs = new ArrayColl<EWSEMail>();
      let newMsgs = new ArrayColl<EWSEMail>();
      let request = {
        m$FindItem: {
          m$ItemShape: {
            t$BaseShape: "IdOnly",
            t$AdditionalProperties: {
              t$FieldURI: [{
                FieldURI: "message:IsRead",
              }, {
                FieldURI: "item:IsDraft",
              }, {
                FieldURI: "item:Categories",
              }, {
                FieldURI: "item:Flag",
              }, {
                FieldURI: "item:Importance",
              }],
              t$ExtendedFieldURI: {
                PropertyTag: IconIndexPidTag,
                PropertyType: "Integer",
              },
            },
          },
          m$IndexedPageItemView: {
            BasePoint: "Beginning",
            Offset: 0,
          },
          m$ParentFolderIds: {
            t$FolderId: {
              Id: this.id,
            },
          },
          Traversal: "Shallow",
        },
      };
      let result: any = { RootFolder: { IncludesLastItemInRange: "false" } };
      while (result?.RootFolder?.IncludesLastItemInRange === "false") {
        result = await this.account.callEWS(request);
        if (!result?.RootFolder?.Items) {
          // This folder is empty.
          break;
        }
        request.m$FindItem.m$IndexedPageItemView.Offset = sanitize.integer(result.RootFolder.IndexedPagingOffset);
        let messages = getEWSItems(result.RootFolder.Items);
        let newMessageIDs = [];
        for (let message of messages) {
          let email = this.getEmailByItemID(sanitize.nonemptystring(message.ItemId.Id));
          if (email) {
            email.setFlags(message);
            await email.saveWritablePropsLocally();
            allMsgs.add(email);
          } else {
            newMessageIDs.push(message.ItemId);
          }
        }
        let newMsgsInIteration = await this.getNewMessageHeaders(newMessageIDs);
        newMsgs.addAll(newMsgsInIteration);
      }

      for (let email of this.messages.subtract(allMsgs)) {
        await this.storage.deleteMessage(email);
      }
      allMsgs.addAll(newMsgs);
      this.messages.replaceAll(allMsgs);
      return newMsgs;
    } finally {
      lock.release();
    }
  }

  async getNewMessageHeaders(newMessageIDs: Array<{ ID: string }>): Promise<ArrayColl<EWSEMail>> {
    let newMsgs = new ArrayColl<EWSEMail>();
    if (newMessageIDs.length) {
      let request = {
        m$GetItem: {
          m$ItemShape: {
            t$BaseShape: "IdOnly",
            t$AdditionalProperties: {
              t$FieldURI: [{
                FieldURI: "message:InternetMessageId",
              }, {
                FieldURI: "message:IsRead",
              }, {
                FieldURI: "message:References",
              }, {
                FieldURI: "message:ReplyTo",
              }, {
                FieldURI: "message:From",
              }, {
                FieldURI: "message:Sender",
              }, {
                FieldURI: "message:ToRecipients",
              }, {
                FieldURI: "message:CcRecipients",
              }, {
                FieldURI: "message:BccRecipients",
              }, {
                FieldURI: "item:ItemClass",
              /* Non-MIME @see EWSEMail.bodyAndAttachmentsFromXML()
              }, {
                FieldURI: "item:Attachments",
              */
              }, {
                FieldURI: "item:Subject",
              }, {
                FieldURI: "item:DateTimeReceived",
              }, {
                FieldURI: "item:InReplyTo",
              }, {
                FieldURI: "item:IsDraft",
              }, {
                FieldURI: "item:DateTimeSent",
              /* Non-MIME
              }, {
                FieldURI: "item:Body",
              */
              }, {
                FieldURI: "item:Categories",
              }, {
                FieldURI: "item:Flag",
              }, {
                FieldURI: "item:Importance",
              /* Non-MIME
              }, {
                FieldURI: "item:TextBody",
              */
              }],
              t$ExtendedFieldURI: {
                PropertyTag: IconIndexPidTag,
                PropertyType: "Integer",
              },
            },
          },
          m$ItemIds: {
            t$ItemId: newMessageIDs,
          },
        },
      };
      try {
        let results = ensureArray(await this.account.callEWS(request));
        for (let result of results) {
          try {
            if (result.ResponseClass == "Error") {
              throw new EWSItemError(result, request);
            }
            let email = this.newEMail();
            email.fromXML(getEWSItem(result.Items));
            await email.saveMetadataLocally();
            newMsgs.add(email);
          } catch (ex) {
            this.account.errorCallback(ex);
          }
        }
      } catch (ex) {
        this.account.errorCallback(ex);
      }
    }
    return newMsgs;
  }

  async downloadMessages(emails: Collection<EWSEMail>): Promise<Collection<EWSEMail>> {
    let downloadedEmail = new ArrayColl<EWSEMail>();
    let emailsToDownload = emails.contents;
    for (let i = 0; i < emailsToDownload.length; i += kMaxCount) {
      let batch = emailsToDownload.slice(i, i + kMaxCount);
      batch = batch.filter((email) => !email.downloadRunOnce.running);
      let request = {
        m$GetItem: {
          m$ItemShape: {
            t$BaseShape: "IdOnly",
            t$IncludeMimeContent: true,
          },
          m$ItemIds: {
            t$ItemId: batch.map(message => ({ Id: message.itemID })),
          },
        },
      };
      try {
        let results = ensureArray(await this.account.callEWS(request));
        for (let result of results) {
          try {
            if (result.ResponseClass == "Error") {
              throw new EWSItemError(result, request);
            }
            let email = emailsToDownload.find(email => email.itemID == getEWSItem(result.Items).ItemId.Id);
            if (email && !email.downloadComplete) {
              let mimeBase64 = sanitize.nonemptystring(getEWSItem(result.Items).MimeContent.Value);
              email.mime = base64ToUint8Array(mimeBase64);
              await email.parseMIME();
              await email.saveCompleteMessage();
              downloadedEmail.add(email);
            }
          } catch (ex) {
            this.account.errorCallback(ex);
          }
        }
      } catch (ex) {
        this.account.errorCallback(ex);
      }
    }

    /*for (let email of this.messages) {
      if (!email.threadID && email.dbID) {
        await email.findThread(this.messages);
      }
    }*/

    return downloadedEmail;
  }

  /** Lists only the new messages, and downloads them.
   * @returns the new messages */
  async getNewMessages(): Promise<Collection<EWSEMail>> {
    return trackMailSync(() => this.getNewMessagesUntracked());
  }

  private async getNewMessagesUntracked(): Promise<Collection<EWSEMail>> {
    let newMsgs = await this.listMessages(); // uses syncState and should be fast
    await this.downloadMessages(newMsgs);
    return newMsgs;
  }

  getEmailByItemID(id: string): EWSEMail | undefined {
    if (!id) {
      return undefined;
    }
    return this.messages.find((m: EWSEMail) => m.itemID == id) as EWSEMail | undefined;
  }

  async moveMessagesToArchiveMailbox(messages: Collection<EMail>): Promise<void> {
    assert(this.account.archiveMailboxRoot, "Archive mailbox is not available");
    assert(!this.isArchiveMailbox, "Message is already in the archive mailbox");
    let sourceMessages = messages.contents as EWSEMail[];
    assert(sourceMessages.length > 0, "Need messages");
    assert(sourceMessages.every(message => message.folder === this), "All messages must be from the same folder");
    assert(sourceMessages.every(message => message.itemID), "Message has no server ID");

    let request = {
      m$ArchiveItem: {
        m$ArchiveSourceFolderId: {
          t$FolderId: {
            Id: this.id,
          },
        },
        m$ItemIds: {
          t$ItemId: sourceMessages.map(message => ({
            Id: message.itemID,
          })),
        },
      },
    };
    let results = ensureArray(await this.account.callEWS(request));
    for (let result of results) {
      if (result.ResponseClass == "Error") {
        throw new EWSItemError(result, request);
      }
    }
    await this.removeMessagesAfterServerMove(messages);
  }

  protected async moveOrCopyMessagesHere(
    action: "move" | "copy",
    messages: Collection<EMail>,
    _sameServer?: boolean,
    onProgress?: MailTransferProgressCallback,
  ) {
    // We can copy messages to and from shared folders for the main account.
    let mainAccount = this.account.mainAccount ?? this.account;
    let sameServer = messages.contents.every(msg => msg.folder.account == mainAccount || msg.folder.account.mainAccount == mainAccount);
    await super.moveOrCopyMessagesHere(action, messages, sameServer, onProgress);
  }

  /**
   * Корзина и спам: пакетный DeleteItem. Базовая реализация отправляла по
   * запросу на письмо одновременно (тысячи при очистке), удаляла письма
   * локально ещё до ответа сервера и не меняла счётчики папки.
   * «Не найдено» значит, что письма на сервере уже нет: убираем и локально.
   */
  override async deleteAllMessages(): Promise<void> {
    if (this.specialFolder != SpecialFolder.Trash && this.specialFolder != SpecialFolder.Spam) {
      await super.deleteAllMessages();
      return;
    }
    if (this.messages.isEmpty && this.countTotal > 0) {
      await this.listMessages();
    }
    // TotalCount учитывает встречи, контакты, задачи и заметки, которых нет
    // в списке писем, а подпапки корзины в него не входят вовсе
    let hasUnlistedItems = this.countTotal > this.messages.length;
    let deleteSubFolders = this.specialFolder == SpecialFolder.Trash && this.subFolders.hasItems;
    let messages = [...this.messages.contents] as EWSEMail[];
    let firstError: Error | null = null;
    for (let i = 0; i < messages.length; i += kMaxCount) {
      let batch = messages.slice(i, i + kMaxCount).filter(message => message.itemID);
      if (!batch.length) {
        continue;
      }
      let request = {
        m$DeleteItem: {
          m$ItemIds: {
            t$ItemId: batch.map(message => ({ Id: message.itemID })),
          },
          DeleteType: "HardDelete",
          // Очистка почтовой папки не должна рассылать отмену встреч
          SendMeetingCancellations: "SendToNone",
          SuppressReadReceipts: true,
        },
      };
      for (let message of batch) {
        this.deletions.add(message.itemID);
      }
      try {
        let results: any[];
        try {
          results = ensureArray(await this.account.callEWS(request));
        } catch (ex) {
          // Единственный ответ с ошибкой callEWS бросает сам
          if (batch.length == 1 && ex instanceof EWSItemError && ex.type == "ErrorItemNotFound") {
            results = [{ ResponseClass: "Success" }];
          } else {
            throw ex;
          }
        }
        if (results.length != batch.length) {
          throw new Error("Exchange returned an incomplete DeleteItem response");
        }
        let deleted: EWSEMail[] = [];
        batch.forEach((message, index) => {
          let result = results[index];
          if (result?.ResponseClass == "Error" && result.ResponseCode != "ErrorItemNotFound") {
            firstError ??= new EWSItemError(result, request);
          } else {
            deleted.push(message);
          }
        });
        let deletedUnread = deleted.filter(message => !message.isRead).length;
        await this.deleteMessagesLocally(deleted);
        this.countTotal = Math.max(0, this.countTotal - deleted.length);
        this.countUnread = Math.max(0, this.countUnread - deletedUnread);
      } finally {
        for (let message of batch) {
          this.deletions.delete(message.itemID);
        }
      }
    }
    // Без ItemId письмо на сервер не отправить, но и на сервере его не найти
    await this.deleteMessagesLocally(this.messages.contents.filter((message: EWSEMail) => !message.itemID));
    if (firstError) {
      throw firstError;
    }
    if (hasUnlistedItems || deleteSubFolders) {
      await this.emptyFolderOnServer(deleteSubFolders);
    }
    this.countTotal = this.messages.length;
    this.countUnread = this.messages.contents.filter(message => !message.isRead).length;
    this.countNewArrived = 0;
  }

  /**
   * «Очистить папку» как в Outlook: EmptyFolder с MoveToDeletedItems переносит
   * всё в «Удалённые» одним запросом, а не MoveItem на все ItemIds сразу.
   * Папка пустеет сразу; если сервер не выполнил EmptyFolder — прежний путь.
   */
  override async clearFolder(): Promise<void> {
    let trash = this.account.findSpecialFolder(SpecialFolder.Trash);
    if (this.specialFolder == SpecialFolder.Trash || this.specialFolder == SpecialFolder.Spam ||
        !(trash instanceof EWSFolder) || trash.account != this.account ||
        // «Удалённые» сервера совпадают с корзиной программы только в своём ящике
        this.account.isDependentAccount || this.isArchiveMailbox || trash.isArchiveMailbox) {
      await super.clearFolder();
      return;
    }
    let messages = [...this.messages.contents] as EWSEMail[];
    let total = Math.max(this.countTotal, messages.length);
    let unread = Math.max(this.countUnread, messages.filter(message => !message.isRead).length);
    let previousCounts = { total: this.countTotal, unread: this.countUnread, newArrived: this.countNewArrived };
    let itemIDs = messages.map(message => message.itemID).filter(Boolean);
    this.clearProgress = { phase: "deleting", completed: 0, total };
    try {
      for (let itemID of itemIDs) {
        this.deletions.add(itemID);
      }
      this.messages.removeAll(messages);
      this.countTotal = 0;
      this.countUnread = 0;
      this.countNewArrived = 0;
      try {
        await this.account.callEWS({
          m$EmptyFolder: {
            m$FolderIds: {
              t$FolderId: {
                Id: this.id,
              },
            },
            DeleteType: "MoveToDeletedItems",
            DeleteSubFolders: false,
          },
        });
      } catch (ex) {
        this.messages.addAll(messages.filter(message => !this.messages.contains(message)));
        this.countTotal = previousCounts.total;
        this.countUnread = previousCounts.unread;
        this.countNewArrived = previousCounts.newArrived;
        if (!(ex instanceof EWSItemError)) {
          throw ex;
        }
        // Не каждый Exchange выполняет EmptyFolder для этой папки. Настоящая
        // ошибка (например, нет прав) повторится и при переносе писем.
        for (let itemID of itemIDs) {
          this.deletions.delete(itemID);
        }
        this.clearProgress = null;
        await super.clearFolder();
        return;
      }
      this.clearProgress = { phase: "deleting", completed: total, total };
      await this.deleteMessagesLocally(messages);
      this.countTotal = this.messages.length;
      this.countUnread = this.messages.contents.filter(message => !message.isRead).length;
      this.countNewArrived = 0;
      // Перенесённое корзина подтянет с сервера при следующей синхронизации
      trash.countTotal += total;
      trash.countUnread += unread;
    } finally {
      for (let itemID of itemIDs) {
        this.deletions.delete(itemID);
      }
      this.clearProgress = null;
    }
  }

  /** Удаляет на сервере всё, что осталось в папке, как «Очистить папку» в
   * Outlook: элементы любых типов и, если нужно, подпапки. */
  protected async emptyFolderOnServer(deleteSubFolders: boolean): Promise<void> {
    await this.account.callEWS({
      m$EmptyFolder: {
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
        DeleteType: "HardDelete",
        DeleteSubFolders: deleteSubFolders,
      },
    });
    if (deleteSubFolders) {
      for (let subFolder of [...this.subFolders.contents]) {
        await subFolder.deleteItLocally();
      }
    }
  }

  protected async moveOrCopyMessagesOnServer(action: "move" | "copy", messages: Collection<EWSEMail>) {
    let actionVerb = sanitize.translate(action, { move: "Move", copy: "Copy" });
    let request = {
      ["m$" + actionVerb + "Item"]: {
        m$ToFolderId: {
          t$FolderId: {
            Id: this.id,
          },
        },
        m$ItemIds: {
          t$ItemId: messages.contents.map(message => ({
            Id: message.itemID,
          })),
        },
        m$ReturnNewItemIds: false,
      },
    };
    // The messages will be deleted locally after this returns,
    // so ensure that none of them failed on the server.
    // При переносе «не найдено» не ошибка: письма в исходной папке на сервере уже
    // нет, и из-за одного такого откатывался весь перенос, оставляя «призраки».
    let isGone = (result: any) => action == "move" && result?.ResponseCode == "ErrorItemNotFound";
    let results: any[];
    try {
      results = ensureArray(await this.account.callEWS(request));
    } catch (ex) {
      if (messages.length == 1 && ex instanceof EWSItemError && isGone(ex.error)) {
        return;
      }
      throw ex;
    }
    for (let result of results) {
      if (result.ResponseClass == "Error" && !isGone(result)) {
        throw new EWSItemError(result, request);
      }
    }
  }

  async addMessage(message: EMail) {
    message.mime ??= await CreateMIME.getMIME(message);
    let request = new EWSCreateItemRequest({ m$SavedItemFolderId: { t$FolderId: { Id: this.id } }, MessageDisposition: "SaveOnly" });
    request.addField("Message", "MimeContent", await blobToBase64(new Blob([message.mime])));
    if (message.tags.hasItems) {
      request.addField("Message", "Categories", { t$String: message.tags.contents.map(tag => tag.name) });
    }
    if (!message.isDraft) {
      request.addField("Message", "ExtendedProperty", { t$ExtendedFieldURI: { PropertyTag: MessageFlagsPidTag, PropertyType: "Integer" }, t$Value: 0 });
    }
    if (message.isStarred) {
      request.addField("Message", "Flag", {
        t$FlagStatus: "Flagged",
        t$StartDate: null,
        t$DueDate: null,
        t$CompleteDate: null,
      });
    }
    request.addField("Message", "IsRead", message.isRead);
    await this.account.callEWS(request);
  }

  async moveFolderHere(folder: EWSFolder) {
    await super.moveFolderHere(folder);
    let request = {
      m$MoveFolder: {
        m$ToFolderId: {
          t$FolderId: {
            Id: this.id,
          },
        },
        m$FolderIds: {
          t$FolderId: {
            Id: folder.id,
          },
        },
      },
    };
    await this.account.callEWS(request);
  }

  async createSubFolder(name: string): Promise<EWSFolder> {
    let folder = await super.createSubFolder(name) as EWSFolder;
    let request = {
      m$CreateFolder: {
        m$ParentFolderId: {
          t$FolderId: {
            Id: this.id,
          },
        },
        m$Folders: {
          t$Folder: {
            t$FolderClass: "IPF.Note",
            t$DisplayName: name,
          },
        },
      },
    };
    let result = await this.account.callEWS(request);
    folder.id = sanitize.nonemptystring(result.Folders.Folder.FolderId.Id);
    this.account.folderMap.set(folder.id, folder);
    return folder;
  }

  async rename(name: string) {
    await super.rename(name);
    let request = {
      m$UpdateFolder: {
        m$FolderChanges: {
          t$FolderChange: {
            t$FolderId: {
              Id: this.id,
            },
            t$Updates: {
              t$SetFolderField: {
                t$FieldURI: {
                  FieldURI: "folder:DisplayName",
                },
                t$Folder: {
                  t$DisplayName: name,
                },
              },
            },
          },
        },
      },
    };
    await this.account.callEWS(request);
  }

  async deleteItOnServer() {
    let request = {
      m$DeleteFolder: {
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
        DeleteType: "SoftDelete",
      },
    };
    await this.account.callEWS(request);
  }

  async markAllRead() {
    let request = {
      m$MarkAllItemsAsRead: {
        m$ReadFlag: true,
        m$SuppressReadReceipts: true,
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
      },
    };
    await this.account.callEWS(request);
    await super.markAllRead();
  }

  async markAllUnread() {
    let request = {
      m$MarkAllItemsAsRead: {
        m$ReadFlag: false,
        m$SuppressReadReceipts: true,
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
      },
    };
    await this.account.callEWS(request);
    await super.markAllUnread();
  }

  async getSharedPersons(): Promise<ArrayColl<PersonUID>> {
    let request = {
      m$GetFolder: {
        m$FolderShape: {
          t$BaseShape: "IdOnly",
          t$AdditionalProperties: {
            t$FieldURI: {
              FieldURI: "folder:PermissionSet",
            },
          },
        },
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
      },
    };
    let result = await this.account.callEWS(request);
    return getSharedPersons(ensureArray(result.Folders.Folder.PermissionSet.Permissions.Permission), this.account.emailAddress);
  }

  async getPermissions(): Promise<ExchangePermission[]> {
    let request = {
      m$GetFolder: {
        m$FolderShape: {
          t$BaseShape: "IdOnly",
          t$AdditionalProperties: {
            t$FieldURI: {
              FieldURI: "folder:PermissionSet",
            },
          },
        },
        m$FolderIds: {
          t$FolderId: {
            Id: this.id,
          },
        },
      },
    };
    let result = await this.account.callEWS(request);
    return ensureArray(result.Folders.Folder.PermissionSet.Permissions.Permission).map(permission => new ExchangePermission(permission));
  }

  async setPermissions(permissions: ExchangePermission[]) {
    let request = {
      m$UpdateFolder: {
        m$FolderChanges: {
          t$FolderChange: {
            t$FolderId: {
              Id: this.id,
            },
            t$Updates: {
              t$SetFolderField: {
                t$FieldURI: {
                  FieldURI: "folder:PermissionSet",
                },
                t$Folder: {
                  t$PermissionSet: {
                    t$Permissions: {
                      t$Permission: permissions.map(permission => permission.toEWSFolderPermission()),
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    await this.account.callEWS(request);
  }
}

/**
 * The EWS Items element contains items grouped by their EWS type.
 * It returns:
 * * `.Message` = EMail
 * * `.MeetingRequest` = Calendar invitation
 * * `.MeetingCancellation` = Calendar event cancelled by organizer
 * ...
 * This function is a convenience for a single item. */
export function getEWSItem(item: any): any {
  return Object.values(item)[0];
}

/** @see getEWSItem()
 * This function is a convenience for a multiple items. */
function getEWSItems(items: any[]): any[] {
  return Object.values(items).flat();
}
