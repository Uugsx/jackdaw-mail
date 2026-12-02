import { ExchangeFolder } from "../EWS/ExchangeFolder";
import { MessageFlagsPidTag } from "../EWS/ExchangeEMail";
import { SpecialFolder, type Folder, type MailTransferProgressCallback } from "../Folder";
import { DeleteStrategy } from "../MailAccount";
import { computeEMailContact, type EMail } from "../EMail";
import { getSharedPersons, ExchangePermission } from "../EWS/ExchangePermission";
import { OWAEMail, owaCategoriesConfirmedAbsent, owaCategoriesPresent } from "./OWAEMail";
import { OWAAccount, kMaxFetchCount } from "./OWAAccount";
import { OWAError, isUnsupportedOptionError } from "./OWAError";
import { OWACreateItemRequest } from "./Request/OWACreateItemRequest";
import { OWADeleteItemRequest } from "./Request/OWADeleteItemRequest";
import { OWAUpdateItemRequest } from "./Request/OWAUpdateItemRequest";
import {
  owaCreateNewSubFolderRequest, owaDeleteFolderRequest, owaEmptyFolderRequest,
  owaDownloadMsgsRequest, owaFindMsgsInFolderRequest, owaFindMsgsByQueryRequest,
  owaSyncFolderItemsRequest,
  owaFolderCountsRequest, owaFolderMarkAllMsgsReadRequest,
  owaGetNewMsgHeadersRequest, owaGetMessageActionFlagsRequest, owaMoveEntireFolderRequest,
  owaMoveOrCopyMsgsIntoFolderRequest, owaArchiveMessagesRequest, owaRenameFolderRequest,
  owaSetFolderPermissionsRequest, owaGetPermissionsRequest
} from "./Request/OWAFolderRequests";
import type { EMailCollection } from "../Store/EMailCollection";
import type { PersonUID } from "../../Abstract/PersonUID";
import { CreateMIME } from "../SMTP/CreateMIME";
import { assert, base64ToUint8Array, blobToBase64, ensureArray, sleep } from "../../util/util";
import { Lock } from "../../util/flow/Lock";
import { RunOnce } from "../../util/flow/RunOnce";
import { sanitize } from "../../../../lib/util/sanitizeDatatypes";
import { ArrayColl, Collection, CollectionObserver } from "svelte-collections";
import { gt } from "../../../l10n/l10n";
import { trackMailSync } from "../mailSyncStatus";

/** Upper bound on `SyncFolderItems` pages in one `updateChangedMessages()`.
 * At `kMaxFetchCount` items per page this covers a very large backlog; what is
 * left over is picked up by the next sync. */
const kMaxSyncPages = 200;
/** Запас страниц сверх размера папки для полного FindItem. */
const kMaxFindItemPagesMargin = 4;
/** Как часто сверять список с сервером при равных счётчиках (мс). */
const kPeriodicReconcileMs = 30 * 60 * 1000;
/** Периодическая сверка — только для папок, обход которых умещается в разумное число страниц. */
const kPeriodicReconcileMaxMessages = 6000;
/** Верхний предел страниц полного FindItem (50 писем на страницу): 50 000 писем. */
const kMaxFindItemPagesLimit = 1000;

/** How long a moved or deleted ItemId stays suppressed, to outlast Exchange's
 * eventually consistent FindItem. Matches the `preserveMovedUntil` window. */
const kDeletionGracePeriodMs = 180_000;
/** Exchange принимает несколько ItemIds в одном запросе DeleteItem. */
const kDeleteItemBatchSize = 50;

/** Ответ DeleteItem — ошибка. «Элемент не найден» ошибкой не считается: письма
 * уже нет на сервере (удалено в Outlook, на телефоне или прошлой очисткой), цель
 * достигнута. Иначе такие письма оставались в корзине «призраками», а каждая
 * следующая очистка падала на них. */
function isDeleteItemFailure(response: any, mayBeStaleID = false): boolean {
  // Письмо перенесли недавно без нового ItemId: «не найдено» относится к старому
  // ID, а само письмо с новым ID на сервере осталось
  if (response?.ResponseCode == "ErrorItemNotFound" && !mayBeStaleID) {
    return false;
  }
  return response?.ResponseClass == "Error" ||
    !!(response?.MessageText && response.ResponseClass != "Success" && response.ResponseCode != "NoError");
}
/** Exchange принимает несколько ItemIds в одном запросе MoveItem. */
const kMoveItemBatchSize = 50;
/** Запасная очистка папки без EmptyFolder: MoveItem пачками с видимым ходом. */
const kClearMoveBatchSize = 200;
/** Не допускать всплеска запросов флагов, покрывая при этом видимый кеш. */
const kActionFlagsBackfillLimit = 200;
/** Общие ящики: только видимая страница, после основной синхронизации. */
const kActionFlagsBackfillLimitShared = 40;
/** Пауза перед необязательным backfill, чтобы не блокировать FindItem/GetItem. */
const kActionFlagsBackfillDelayMs = 2_500;
const kActionFlagsBackfillDelaySharedMs = 4_000;
/** Неполный скан вложений не должен стартовать заново на каждом mail poll. */
const kAttachmentFlagsRetryMs = 5 * 60_000;
/** Повтор backfill, пока у свежих писем нет подтверждённых категорий. */
const kCategoryBackfillRetryMs = 3_000;
const kCategoryBackfillRetrySharedMs = 5_000;
/** Сколько верхних писем проверять при открытии папки из кеша. */
const kRecentCategoryRefreshCount = 50;
/** Повторить поиск заголовка, если счётчик уже обновился, а синхронизация ещё отставала. */
const kServerCountSyncRetryDelaysSeconds = [0.5, 1, 2, 3];
/** Сколько после свежего роста unread догоняем строки быстрой страницей.
 * Расхождение «бейдж > непрочитанные в кеше» само по себе не триггер: непрочитанные
 * могут лежать за пределами загруженной страницы. Триггер — только недавний рост. */
const kUnreadChaseWindowMs = 60_000;
/** Не повторять дорогой постраничный поиск unread чаще этого интервала. */
const kUnreadReconcileRetryMs = 30_000;
/** Страниц SyncFolderItems за один проход при первичном baseline-обходе,
 * чтобы не держать блокировку папки минуты подряд на папках в десятки тысяч писем. */
const kDeltaBaselinePagesPerPass = 8;
/** Свежие счётчики (например, сразу после badge-опроса) не дублируются GetFolder. */
const kRecentCountRefreshSkipMs = 5_000;
/** GetItem-обновление видимой страницы, пока папка открыта (Outlook rules/push). */
const kVisibleMetadataRefreshMs = 12_000;
const kVisibleMetadataRefreshSharedMs = 8_000;
/** Не повторять полную сверку локальных unread чаще этого интервала. */
const kCachedReadStateReconcileRetryMs = 30_000;
/** Проверять последние письма, даже если счётчики Exchange не изменились. */
const kOpenFolderRecentRefreshMs = 15_000;
/** Не считать «без категорий» окончательным для свежих писем (Exchange rules). */
const kRecentCategoryGraceMs = 15 * 60_000;
/** Максимум страниц для догрузки текущего дня: 24 × 50 = 1200 заголовков. */
const kRecentDayFindItemPages = 24;
/** Не держать блокировку папки на всём проходе: четыре страницы за один фоновой шаг. */
const kRecentDayBackgroundPages = 4;
/** Пауза между фоновыми шагами даёт основному опросу папки пройти первым. */
const kRecentDayContinuationDelayMs = 250;
/** Повторять незавершённую догрузку текущего дня не чаще раза в 15 секунд. */
const kRecentDaySyncRetryMs = 15_000;
/** Сколько раз подряд дельта может упереться в незагруженные заголовки, прежде
 * чем токен всё-таки сдвигается: письмо, которое GetItem не отдаёт никогда,
 * не должно навсегда остановить доставку новой почты. Пропуск затем закрывает
 * проверка истории (`verifyRecentHistory`). */
const kDeltaHeaderRetryLimit = 3;
/** Глубина первой проверки истории после обновления, пока граница ещё не сохранена. */
const kHistoryVerifyInitialWindowMs = 45 * 24 * 60 * 60_000;
/** Запас под отставание индекса FindItem и разницу часов клиента и сервера. */
const kHistoryVerifyOverlapMs = 60 * 60_000;
/** Не опрашивать FindItem ради проверки истории чаще этого интервала. */
const kHistoryVerifyIntervalMs = 60_000;
/** Страниц FindItem за один проход проверки истории (40 × 50 = 2000 заголовков). */
const kHistoryVerifyPagesPerPass = 40;
/** Страниц FindItem за один шаг догрузки старой истории (10 × 50 = 500 заголовков).
 * Шаг держит `listMessagesLock`, поэтому он короткий: опрос открытой папки не ждёт. */
const kOlderHistoryPagesPerPass = 10;
/** Пауза между шагами догрузки старой истории: запросы идут строго по одному,
 * а опрос папки и действия пользователя успевают пройти между шагами. */
const kOlderHistoryContinuationDelayMs = 300;
/** Не повторять завершённый или сорвавшийся обход старой истории чаще этого интервала. */
const kOlderHistoryRetryMs = 5 * 60_000;
/** Версия правил обхода старой истории, при которых записан его итог
 * `olderHistoryCompletedGap`. Итог другой версии обход не останавливает. */
const kOlderHistoryWalkVersion = 2;
/** AQS-фильтр Exchange возвращает именно письма, полученные сегодня. */
const kRecentDayQuery = "received:today";
/** Каноническое значение boolean для AQS/EWS: Exchange ожидает `false`, а не `no`. */
const kUnreadAQSQuery = "isread:false";
/** Совместимость со старыми OWA, которые принимают только Outlook-форму. */
const kLegacyUnreadAQSQuery = "isread:no";

function dateFromOWAListItem(item: any): Date | null {
  let value = item?.DateTimeReceived ?? item?.DateTimeSent;
  if (value && typeof value == "object" && "Value" in value) {
    value = value.Value;
  }
  if (!(typeof value == "string" || typeof value == "number" || value instanceof Date)) {
    return null;
  }
  let date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

interface MovedTwinIndex {
  byMessageID: Map<string, OWAEMail[]>;
  bySubjectFrom: Map<string, OWAEMail[]>;
}

function movedTwinKey(message: OWAEMail): string {
  return (message.subject || "").trim() + "\u0000" + (message.from?.emailAddress?.toLowerCase() ?? "");
}

function pushToIndex(index: Map<string, OWAEMail[]>, key: string, message: OWAEMail): void {
  let list = index.get(key);
  if (list) {
    list.push(message);
  } else {
    index.set(key, [message]);
  }
}

export class OWAFolder extends ExchangeFolder {
  declare account: OWAAccount;
  declare readonly messages: EMailCollection<OWAEMail>;
  /** dbID/itemID → keep through FindItem replaceAll until this time (ms). */
  protected preserveMovedUntil = new Map<string, number>();
  declare readonly subFolders: ArrayColl<OWAFolder>;
  declare readonly deletions: Set<string>;
  // A decrease means that a recent-page poll cannot detect which local item moved or was deleted.
  protected countTotalDecreased = false;
  /** After SyncFolderItems proves unsupported on this server, stay on FindItem. */
  protected syncFolderItemsUnsupported = false;
  /** Header/unread fetches must not wait on a full-folder FindItem reconcile. */
  protected quickFetchLock = new Lock();
  /** Coalesce the primary and shared-mailbox pollers into one recent sync. */
  protected recentSyncRunOnce = new RunOnce<ArrayColl<OWAEMail>>();
  /** Объединять постраничную догрузку непрочитанных писем. */
  protected unreadSyncRunOnce = new RunOnce<ArrayColl<OWAEMail>>();
  /** Не запускать несколько ручных обновлений unread-счётчика одновременно. */
  protected unreadFilterSyncRunOnce = new RunOnce<boolean>();
  /** Счётчик сервера изменился, пока быстрая синхронизация уже выполнялась. */
  protected recentSyncPending = false;
  /** Объединять синхронизации заголовков по счётчику без потери последнего значения. */
  protected serverCountSyncRunOnce = new RunOnce<ArrayColl<OWAEMail>>();
  /** Не запускать несколько одинаковых повторов, пока Exchange догоняет счётчик. */
  protected serverCountSyncRetryRunOnce = new RunOnce<void>();
  /** Глубина заглушения уведомлений папки на время синхронизации.
   * Восстановление идёт по счётчику, а не по сохранённому снимку: снимок,
   * захваченный параллельным проходом, навсегда оставлял папку заглушённой —
   * счётчики менялись, а sidebar не перерисовывался до смены вкладки. */
  protected observerMuteDepth = 0;
  protected observerMuteOuter = false;
  /** Не показывать исходную загрузку папки как новое письмо. */
  protected hasCompletedInitialSync = false;
  /** Пометить письма следующей синхронизации как пришедшие по push-событию. */
  protected notifyNextSyncMessagesAsNew = false;
  /** Запрос списка намеренно не содержит нестабильные дополнительные свойства. */
  protected actionFlagsCheckedIDs = new Set<string>();
  protected actionFlagsBackfillTimer: ReturnType<typeof setTimeout> | null = null;
  protected actionFlagsBackfillRunning = false;
  /** Не допускать параллельных GetItem для видимой папки. */
  protected visibleMetadataRefreshPromise: Promise<void> | null = null;
  /** Не допускать параллельных сверок локальных непрочитанных писем. */
  protected cachedReadStateReconcilePromise: Promise<void> | null = null;
  /** Время последней сверки локальных непрочитанных писем. */
  protected lastCachedReadStateReconcileAt = 0;
  /** Долгий проход по флагам вложений не должен удерживать очередь новых писем. */
  protected attachmentFlagsSyncRunOnce = new RunOnce<void>();
  protected nextAttachmentFlagsSyncAt = 0;
  /** Не допускать параллельных проверок счётчика открытой папки. */
  protected openFolderRefreshPromise: Promise<void> | null = null;
  /** Время последней независимой проверки последних писем открытой папки. */
  protected lastOpenFolderRecentRefreshAt: number | null = null;
  /** Объединять постраничную догрузку заголовков текущего дня. */
  protected recentDaySyncRunOnce = new RunOnce<void>();
  /** Не допускать параллельных фоновых цепочек догрузки текущего дня. */
  protected recentDayBackgroundPumpRunOnce = new RunOnce<void>();
  /** Ограничивает повторы незавершённого прохода текущего дня. */
  protected recentDaySyncAttemptAt = 0;
  protected recentDaySyncAttemptKey: string | null = null;
  protected recentDaySyncAttemptOffset = 0;
  /** Следующая страница фоновой догрузки текущего дня. */
  protected recentDaySyncOffset = 0;
  protected recentDaySyncOffsetKey: string | null = null;
  protected recentDaySyncContinuationTimer: ReturnType<typeof setTimeout> | null = null;
  /** День, для которого уже достигнута граница 00:00. */
  protected recentDaySyncCompletedKey: string | null = null;
  /** Первый проход текущего дня идёт через AQS; при игнорировании фильтра
   * возвращаемся к проверенному FindItem от конца shared-папки. */
  protected recentDaySyncUseQuery = true;
  protected recentDaySyncQueryKey: string | null = null;
  /** Последняя страница date-bound FindItem. Нужна для защиты от OWA,
   * который повторяет одну и ту же страницу при изменении Offset. */
  protected recentDaySyncLastPageSignature: string | null = null;
  protected recentDaySyncPageRepeated = false;
  protected recentDaySyncSawCurrentDay = false;
  protected recentDaySyncSawAnyCurrentDay = false;
  protected recentDaySyncSawMessages = false;
  /** Для shared-папок первый обычный проход может вернуть старую страницу
   * из-за BasePoint=End; после него один раз пробуем сортированный Beginning. */
  protected recentDaySyncAlternateAttempted = false;
  /** QueryString может завершиться пустой страницей раньше штатного FindItem. */
  protected recentDaySyncQueryExhausted = false;
  /** Токен дельты, на котором GetItem вернул не все заголовки, и число таких попыток. */
  protected deltaHeaderRetryState: string | null = null;
  protected deltaHeaderRetryCount = 0;
  /** До этого момента (мс, время сервера по письмам) история папки проверена
   * без пропусков. Хранится в БД: после долгого перерыва проверка продолжается
   * с этой границы, а не с первой страницы свежих писем. */
  protected historyVerifiedUntil: number | null = null;
  protected historyVerifyAttemptAt = 0;
  /** Смещение FindItem, на котором остановился прерванный по лимиту проход. */
  protected historyVerifyResumeOffset = 0;
  protected historyVerifyRunOnce = new RunOnce<ArrayColl<OWAEMail>>();
  /** Смещение FindItem (от новых писем к старым), с которого продолжится
   * догрузка старой истории. Хранится в БД, чтобы после перезапуска не
   * перечитывать уже пройденные страницы десятков тысяч писем. */
  protected olderHistoryResumeOffset = 0;
  /** Разница «счётчик сервера − строки в кеше» после последнего полного обхода.
   * Письма, которые GetItem не отдаёт, не должны запускать обход заново. */
  protected olderHistoryCompletedGap: number | null = null;
  protected olderHistoryNextAttemptAt = 0;
  /** Explicit Logon не отдал строки папки: обход идёт в delegate-контексте */
  protected olderHistoryViaDelegate = false;
  protected olderHistoryPumpRunOnce = new RunOnce<void>();

  /** Некоторые on-prem/shared OWA не умеют десериализовать AQS FindItem. */
  protected isRecentDayQueryUnsupportedError(ex: unknown): boolean {
    return ex instanceof OWAError &&
      /Cannot deserialize object of type FindItemJsonRequest/i.test(ex.message);
  }

  /**
   * Некоторые старые OWA понимают `isread:no`, но отклоняют документированный
   * AQS-вариант `isread:false`. Ошибка должна переключать только этот запрос,
   * а не прерывать ручное представление «Непрочитанные».
   */
  protected isUnreadQueryUnsupportedError(ex: unknown): boolean {
    if (!(ex instanceof OWAError)) {
      return false;
    }
    return [
      "ErrorInvalidArgument",
      "ErrorInvalidPropertyRequest",
      "ErrorInvalidRequest",
      "ErrorPropertyRequestFailed",
      "ErrorSchemaValidation",
    ].includes(ex.type) || /AQS|QueryString|isread|Cannot deserialize/i.test(ex.message);
  }

  /** Предел страниц FindItem за один проход: размер папки + запас.
   * Фиксированный кап покрывал только 10 000 писем — на больших папках
   * полная сверка не завершалась никогда, призрак удалённого на сервере
   * письма оставался в кеше навсегда, а обход гонялся каждым циклом. */
  protected maxFindItemPages(): number {
    let size = Math.max(this.countTotal, this.messages.length, kMaxFetchCount);
    return Math.min(kMaxFindItemPagesLimit, Math.ceil(size / kMaxFetchCount) + kMaxFindItemPagesMargin);
  }

  /** Предел страниц для поиска unread учитывает и серверный unread-счётчик. */
  protected maxUnreadFindItemPages(): number {
    // Здесь нельзя ориентироваться на TotalCount: если конкретный OWA-сервер
    // проигнорировал AQS-фильтр, такой лимит превращает поиск unread в полный
    // обход десятков тысяч писем и оставляет глобальный спиннер включённым.
    let missingUnread = Math.max(0, this.countUnread - this.localUnreadCount());
    let size = Math.max(missingUnread, kMaxFetchCount);
    return Math.min(kMaxFindItemPagesLimit, Math.ceil(size / kMaxFetchCount) + kMaxFindItemPagesMargin);
  }

  protected recentDayStart(): Date {
    let start = new Date();
    start.setHours(0, 0, 0, 0);
    return start;
  }

  protected recentDayKey(date: Date): string {
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }

  /** Время последней локальной отметки прочитанности для защиты от лага Exchange. */
  protected lastMarkReadAt = 0;
  /** Последний необработанный счётчик, полученный непосредственно от Exchange. */
  protected lastServerCountTotal: number | null = null;
  protected lastServerCountUnread: number | null = null;
  /** Счётчик TotalCount до серии локальных отметок прочитанности. */
  protected readMutationBaseTotal: number | null = null;
  /** Уровень непрочитанных на сервере до начала серии локальных отметок.
   * Позволяет отличить устаревший ответ (он не ниже этого уровня) от чужого
   * чтения в Outlook/вебе (сервер уходит ниже нашего ожидания). */
  protected preMutationServerUnread: number | null = null;
  /** Направление последней серии отметок: true — возвращали в непрочитанные. */
  protected lastMutationRaised: boolean | null = null;
  /** Ожидаемый локальный счётчик после последней отметки прочитанности. */
  protected localUnreadAfterReadMutation: number | null = null;
  /** Момент последнего применения серверных счётчиков (GetFolder/FindFolder). */
  protected lastCountRefreshAt = 0;
  /** Момент последнего роста unread по данным сервера (окно «догона» строк). */
  protected lastUnreadIncreaseAt = 0;
  /** Момент последней попытки постраничной догрузки непрочитанных писем. */
  protected lastUnreadReconcileAt = 0;
  /**
   * Локальная точка отсчёта после успешного удаления писем.
   *
   * GetFolder может ещё несколько минут возвращать старые TotalCount/UnreadCount.
   * Без этой точки старый UnreadCount выглядит как новые письма, если локальный
   * TotalCount уже уменьшился после пакетного DeleteItem/MoveItem.
  */
  protected localDeleteMutationBaseTotal: number | null = null;
  protected localDeleteMutationExpectedTotal: number | null = null;
  protected localDeleteMutationExpectedUnread: number | null = null;

  newEMail(): OWAEMail {
    return new OWAEMail(this);
  }

  /** Проверяет наличие ожидающих применения на сервере отметок прочитанности. */
  hasPendingReadMutations(): boolean {
    for (let message of this.messages) {
      if (message instanceof OWAEMail && message.hasPendingReadState()) {
        return true;
      }
    }
    return false;
  }

  /** Фиксирует серверную точку отсчёта до локального изменения прочитанности. */
  noteLocalReadMutation(expectedUnread = this.countUnread): void {
    // Сохраняем базу именно для текущей операции. Если папка получает новые
    // письма после отметки, последующие ответы Exchange должны добавлять их
    // к одной и той же базе, а не считать только дельту между соседними
    // ответами. Следующая локальная отметка начнёт новую операцию.
    // FindItem/полная сверка могут увидеть письма раньше, чем GetFolder
    // обновит сырой счётчик. Берём актуальный эффективный TotalCount, иначе
    // эти уже полученные письма выглядят как новые после отметки прочитанными
    // и удерживают устаревший бейдж непрочитанных.
    this.readMutationBaseTotal = this.countTotal;
    this.lastServerCountUnread ??= this.countUnread;
    // Новый цикл отметок или смена направления (прочитал ↔ непрочитано):
    // фиксируем уровень сервера до операции — он отличает устаревший ответ
    // (не ниже этого уровня) от чужого чтения (сервер уходит ниже ожидания).
    let raised = expectedUnread > (this.localUnreadAfterReadMutation ?? expectedUnread);
    if (raised != this.lastMutationRaised || this.preMutationServerUnread == null) {
      this.preMutationServerUnread = this.lastServerCountUnread;
    }
    this.lastMutationRaised = raised;
    this.lastMarkReadAt = Date.now();
    this.localUnreadAfterReadMutation = Math.max(0, expectedUnread);
    this.dirty = true;
  }

  /** Фиксирует локально удалённые письма до обновления счётчиков Exchange. */
  noteLocalDeleteMutation(deletedTotal = 1, deletedUnread = 0): void {
    if (deletedTotal <= 0) {
      return;
    }
    if (this.localDeleteMutationBaseTotal == null) {
      this.localDeleteMutationBaseTotal = this.countTotal;
    }
    this.localDeleteMutationExpectedTotal = Math.max(0, this.countTotal - deletedTotal);
    this.localDeleteMutationExpectedUnread = Math.max(0, this.countUnread - deletedUnread);
    this.dirty = true;
  }

  protected clearLocalDeleteMutation(): void {
    this.localDeleteMutationBaseTotal = null;
    this.localDeleteMutationExpectedTotal = null;
    this.localDeleteMutationExpectedUnread = null;
  }

  /**
   * Защита от устаревшего серверного счётчика Exchange после локального прочтения.
   * Exchange пересчитывает FindFolder/GetFolder счётчик с задержкой в несколько секунд/минут.
   */
  /**
   * Защита от устаревшего серверного счётчика Exchange после локального прочтения.
   * Exchange пересчитывает FindFolder/GetFolder счётчик с задержкой в несколько секунд.
   * Возвращает итоговый unread, признак подавления и признак чужого чтения.
   */
  protected resolveStaleServerUnread(countTotal: number, countUnread: number): {
    effectiveUnread: number;
    suppressed: boolean;
    externalRead: boolean;
  } {
    let recentlyMarked = Date.now() - this.lastMarkReadAt < 120_000;
    let hasPendingReadMutation = this.hasPendingReadMutations();
    let hasLocalDeleteMutation = this.localDeleteMutationBaseTotal != null;
    if (!this.haveReadFolder && !recentlyMarked && !hasPendingReadMutation && !hasLocalDeleteMutation) {
      return { effectiveUnread: countUnread, suppressed: false, externalRead: false };
    }
    let localUnread = this.localUnreadCount();
    if (hasLocalDeleteMutation && countTotal <= this.localDeleteMutationBaseTotal! &&
        countUnread > Math.max(this.localDeleteMutationExpectedUnread ?? 0, localUnread)) {
      // Пока TotalCount не превысил предудалённый уровень, это может быть
      // старый ответ GetFolder. Не возвращаем в бейдж уже удалённые unread.
      return {
        effectiveUnread: Math.max(this.localDeleteMutationExpectedUnread ?? 0, localUnread),
        suppressed: true,
        externalRead: false,
      };
    }
    if (recentlyMarked || hasPendingReadMutation) {
      let previousServerTotal = this.readMutationBaseTotal ??
        this.lastServerCountTotal ?? this.countTotal;
      let newArrivals = Math.max(0, countTotal - previousServerTotal);
      let expectation = (this.localUnreadAfterReadMutation ?? this.countUnread) + newArrivals;
      // Счётчик НИЖЕ нашего ожидания устареванием объяснить нельзя
      // (устаревание только завышает): если наши отметки уровень понижали,
      // это чужое чтение в Outlook/вебе — принимаем серверное значение.
      let mutationsLowered = (this.localUnreadAfterReadMutation ?? this.countUnread) <=
        (this.preMutationServerUnread ?? this.countUnread);
      if (!hasPendingReadMutation && mutationsLowered && countUnread < expectation) {
        return { effectiveUnread: countUnread, suppressed: false, externalRead: true };
      }
      let minimumUnread = Math.max(this.localUnreadAfterReadMutation ?? this.countUnread,
        localUnread);
      let expectedUnread = Math.max(minimumUnread,
        (this.localUnreadAfterReadMutation ?? minimumUnread) + newArrivals);
      return {
        effectiveUnread: Math.max(minimumUnread, Math.min(countUnread, expectedUnread)),
        suppressed: true,
        externalRead: false,
      };
    }
    let newArrivals = Math.max(0, countTotal - this.countTotal);
    let expectedMaxUnread = Math.max(localUnread, this.countUnread) + newArrivals;
    if (countUnread <= expectedMaxUnread) {
      return { effectiveUnread: countUnread, suppressed: false, externalRead: false };
    }
    // «Всё прочитано, а сервер внезапно reports unread» — устаревший ответ,
    // но только пока TotalCount не вырос. Новый почтовый шторм на прочитанной
    // папке растит и Total: иначе бейдж навсегда оставался на нуле.
    let suppress = hasPendingReadMutation || recentlyMarked ||
      (this.countUnread == 0 && localUnread == 0 && countTotal <= this.countTotal);
    return {
      effectiveUnread: suppress
        ? Math.min(countUnread, this.countUnread + newArrivals)
        : countUnread,
      suppressed: suppress,
      externalRead: false,
    };
  }

  /** Сырой серверный unread расходится с защищённым итогом — не верить ему. */
  isSuppressingStaleServerUnread(countTotal: number, countUnread: number): boolean {
    let resolution = this.resolveStaleServerUnread(countTotal, countUnread);
    if (resolution.externalRead) {
      return false;
    }
    return resolution.suppressed && countUnread != resolution.effectiveUnread;
  }

  applyServerCounts(countTotal: number, countUnread: number): void {
    // Sticky: only a completed reconcile clears it. Clearing here would drop a
    // pending RowDeleted reconcile as soon as the next badge refresh arrives.
    if (countTotal < this.countTotal) {
      this.countTotalDecreased = true;
    }
    let resolution = this.resolveStaleServerUnread(countTotal, countUnread);
    let effectiveUnread = resolution.effectiveUnread;
    let effectiveTotal = countTotal;
    if (this.localDeleteMutationBaseTotal != null && countTotal <= this.localDeleteMutationBaseTotal) {
      // Не восстанавливаем старый TotalCount, пока сервер не подтвердил
      // пакетное удаление. Локальная коллекция уже содержит правильный объём.
      effectiveTotal = Math.min(countTotal, Math.max(this.countTotal,
        this.localDeleteMutationExpectedTotal ?? 0));
    }
    if ((!resolution.suppressed && !resolution.externalRead) ||
        countUnread == (this.localUnreadAfterReadMutation ?? countUnread)) {
      // Сервер подтвердил ожидание серии (или окно вышло) — следующий цикл
      // отметок снимает новый предоперационный уровень. Чужое чтение уровень
      // не закрывает: сервер может уйти ещё ниже.
      this.preMutationServerUnread = null;
    }
    if (effectiveUnread > this.countUnread) {
      this.countNewArrived += effectiveUnread - this.countUnread;
      this.lastUnreadIncreaseAt = Date.now();
    } else if (effectiveUnread < this.countUnread) {
      this.countNewArrived = Math.max(0, this.countNewArrived - (this.countUnread - effectiveUnread));
    }
    if (effectiveUnread < this.localUnreadCount()) {
      // Бейдж ушёл ниже непрочитанных в кеше: чужие отметки ещё не дошли
      // до строк — перевернём видимые страницы GetItem-обновлением.
      this.refreshVisibleMessageMetadataInBackground();
    }
    this.lastCountRefreshAt = Date.now();
    if (this.countTotal != effectiveTotal || this.countUnread != effectiveUnread) {
      this.dirty = true;
      if (this.recentSyncRunOnce.running) {
        this.recentSyncPending = true;
      }
    }
    this.countTotal = effectiveTotal;
    this.countUnread = effectiveUnread;
    this.lastServerCountTotal = countTotal;
    this.lastServerCountUnread = countUnread;
    // Не закрываем защиту только по одному GetFolder-снимку. Ответы Exchange
    // могут прийти не по порядку: после уже актуального TotalCount способен
    // вернуться старый снимок с прежним UnreadCount. Состояние снимается
    // авторитетной полной сверкой в markCountsReconciled(true).
  }

  fromJSON(json: any, archiveMailbox = false) {
    // Fall back rather than throw: `sanitize.integer()` and
    // `sanitize.nonemptylabel()` throw when the field is absent, and this runs
    // inside the hierarchy listing, where one odd folder would otherwise leave
    // the user with no folders at all.
    let countTotal = sanitize.integer(json.TotalCount, this.countTotal);
    let countUnread = sanitize.integer(json.UnreadCount, this.countUnread);
    this.applyServerCounts(countTotal, countUnread);
    this.isArchiveMailbox = archiveMailbox;
    this.isArchiveMailboxRoot = false;
    this.specialFolder = SpecialFolder.Normal;
    this.id = sanitize.nonemptystring(json.FolderId?.Id ?? json.FolderId?.id ?? json.FolderId, "");
    this.name = sanitize.nonemptylabel(json.DisplayName, this.name ?? this.id);
    let distinguishedFolderID = typeof json.DistinguishedFolderId == "string"
      ? json.DistinguishedFolderId
      : json.DistinguishedFolderId?.Id;
    switch (distinguishedFolderID?.toLowerCase()) { // allowed to be null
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
    // Папки сетевого архива по имени не угадываем: «Входящие» архива не
    // входящие аккаунта. Иначе архив на десятки тысяч писем попадал в
    // уведомления, приоритетный опрос и полную дельта-синхронизацию «Входящих»,
    // занимая общую очередь запросов при каждом запуске.
    if (this.specialFolder == SpecialFolder.Normal && this.name && !archiveMailbox) {
      let lowerName = this.name.toLowerCase().trim();
      if (lowerName == "inbox" || lowerName == "входящие") {
        this.specialFolder = SpecialFolder.Inbox;
      } else if (lowerName == "deleted items" || lowerName == "deleted" || lowerName == "удаленные" || lowerName == "удалённые" || lowerName == "корзина" || lowerName == "мусор" || lowerName == "trash") {
        this.specialFolder = SpecialFolder.Trash;
      } else if (lowerName == "sent items" || lowerName == "sent" || lowerName == "отправленные") {
        this.specialFolder = SpecialFolder.Sent;
      } else if (lowerName == "drafts" || lowerName == "черновики") {
        this.specialFolder = SpecialFolder.Drafts;
      } else if (lowerName == "junk email" || lowerName == "junk" || lowerName == "спам" || lowerName == "нежелательная почта") {
        this.specialFolder = SpecialFolder.Spam;
      } else if ((lowerName == "archive" || lowerName == "архив") && !archiveMailbox) {
        this.specialFolder = SpecialFolder.Archive;
      }
    }
  }

  /** Pull TotalCount/UnreadCount from Exchange and reconcile local state. */
  async refreshCountsFromServer(): Promise<void> {
    let result = await this.account.callOWA(
      owaFolderCountsRequest(this.id),
      this.account.isDependentAccount ? this.account.username : undefined,
    );
    let folder = result?.Folders?.[0];
    if (!folder) {
      return;
    }
    let countTotal = sanitize.integer(folder.TotalCount);
    let countUnread = sanitize.integer(folder.UnreadCount);
    let previousUnread = this.countUnread;
    let previousTotal = this.countTotal;
    this.applyServerCounts(countTotal, countUnread);
    await this.readFolder();
    if (countUnread != previousUnread || countTotal != previousTotal || this.dirty || this.needsRecentRefresh()) {
      await this.getNewMessages(true);
    }
  }

  /** Whether local message state is behind the server folder counters. */
  isBehindServer(): boolean {
    return this.needsRecentRefresh();
  }

  /** Считает непрочитанные письма в локальном кеше. */
  protected localUnreadCount(): number {
    let localUnread = 0;
    for (let message of this.messages) {
      if (!message.isRead) {
        localUnread++;
      }
    }
    return localUnread;
  }

  unreadBehindServer(): boolean {
    return this.countUnread > this.localUnreadCount();
  }

  /** Сбрасывает dirty после завершённого прохода, если список не расходится со счётчиками.
   * Сам счётчик непрочитанных считает сервер: частичный кеш не может его
   * ни повышать, ни обнулять — иначе бейдж «залипает» на устаревших строках
   * (например, после почтового шторма, прочитанного в Outlook). */
  protected markCountsReconciled(authoritative = false): void {
    if (this.countTotal == this.messages.length || (this.messages.hasItems && !this.countTotalDecreased) || this.messages.length <= this.countTotal) {
      this.dirty = false;
      this.countTotalDecreased = false;
    }
    if (authoritative) {
      this.clearLocalDeleteMutation();
    }
  }

  async withQuickFetchLock<T>(fn: () => Promise<T>): Promise<T> {
    let lock = await this.quickFetchLock.lock();
    try {
      return await fn();
    } finally {
      lock.release();
    }
  }

  /** Выполняет чтение shared-папки в контексте делегированного ящика. */
  protected async callFolderDelegateOWA(request: any): Promise<any> {
    let mainAccount = this.account.mainAccount;
    let delegateAnchor = this.account.emailAddress ?? this.account.username;
    if (mainAccount instanceof OWAAccount && delegateAnchor) {
      return await mainAccount.callOWA(request, undefined, delegateAnchor);
    }
    return await this.account.callOWA(request);
  }

  /** Выполняет чтение shared-папки через явный mailbox-контекст. */
  protected async callFolderExplicitOWA(request: any): Promise<any> {
    let mailbox = this.account.isDependentAccount ? this.account.username : undefined;
    return await this.account.callOWA(request, mailbox);
  }

  /**
   * Счётчики shared-папки получают через explicit mailbox, а строки — через
   * delegate-контекст. Exchange может вернуть корректный UnreadCount для
   * explicit GetFolder, но неполный FindItem в том же контексте.
   */
  protected async callFolderSyncOWA(request: any): Promise<any> {
    let mailbox = this.account.isDependentAccount ? this.account.username : undefined;
    if (!mailbox) {
      return this.account.callOWA(request);
    }
    try {
      return await this.account.callOWA(request, mailbox);
    } catch (ex) {
      // При лимите explicit-сессий сохраняем прежний delegate-fallback.
      if (!(ex instanceof OWAError && ex.isSessionLimit)) {
        throw ex;
      }
      return await this.account.callOWA(request);
    }
  }

  markNextSyncMessagesAsNew(): void {
    this.notifyNextSyncMessagesAsNew = true;
  }

  protected newMessagesAreArrivals(): boolean {
    return this.notifyNextSyncMessagesAsNew || this.hasCompletedInitialSync || this.messages.hasItems;
  }

  protected completeInitialSync(): void {
    this.hasCompletedInitialSync = true;
    this.notifyNextSyncMessagesAsNew = false;
  }

  /**
   * Свежий рост unread ещё не подтверждён строками в кеше: догоняем быстрой
   * страницей, пока окно активно. Расхождение «бейдж > непрочитанные в кеше»
   * само по себе триггером не является — непрочитанные могут лежать за
   * пределами загруженной страницы, и вечный догон превращался в шторм
   * запросов и SessionLimit.
   */
  protected unreadChaseActive(): boolean {
    return this.unreadBehindServer() &&
      Date.now() - this.lastUnreadIncreaseAt < kUnreadChaseWindowMs;
  }

  /**
   * Маленькая папка: одна авторитетная страница дешевле и точнее любых
   * эвристик, а штормов на таких размерах не бывает. Большая папка с
   * расхождением «бейдж > кеш» не сканируется: непрочитанные могут лежать
   * за пределами загруженной страницы.
   */
  protected needsSmallFolderUnreadReconcile(): boolean {
    return this.countTotal > 0 &&
      this.countTotal <= kMaxFetchCount * 2 &&
      this.unreadBehindServer();
  }

  /** Неполный unread-кеш не должен запускать общий проход папки повторно. */
  protected needsGeneralRefresh(): boolean {
    return this.isBehindServer() &&
      (!this.unreadBehindServer() || this.countTotalDecreased || this.messages.length > this.countTotal);
  }

  /** Delta-sync (SyncFolderItems) доступен папке: есть токен или папка «горячая». */
  protected shouldUseDeltaSync(): boolean {
    if (this.syncFolderItemsUnsupported || !this.id) {
      return false;
    }
    if (typeof this.syncState == "string") {
      return true;
    }
    return this.isDeltaSyncFolder();
  }

  /** Папки постоянной синхронизации: открытая, входящие и папки с уведомлениями.
   * Только они устанавливают baseline-токен — это полный обход, который не нужен
   * ленивым папкам, живущим на счётчиках. */
  protected isDeltaSyncFolder(): boolean {
    return this.account.watchedFolder === this ||
      this.specialFolder == SpecialFolder.Inbox ||
      this.account.isNotificationFolder(this);
  }

  /**
   * Один проход дельты: Create/ReadFlagChange/Delete события с сервера.
   * Возвращает новые письма или null, если дельта неприменима (нет токена у
   * «холодной» папки, сервер не поддерживает SyncFolderItems).
   */
  protected async deltaSyncFolder(): Promise<ArrayColl<OWAEMail> | null> {
    if (!this.shouldUseDeltaSync()) {
      return null;
    }
    try {
      return await this.updateChangedMessages();
    } catch (ex) {
      if (ex instanceof OWAError && this.isSyncFolderItemsUnsupportedError(ex)) {
        this.syncFolderItemsUnsupported = true;
        console.warn("OWA SyncFolderItems unsupported; falling back to FindItem", this.name);
        return null;
      }
      if (ex instanceof OWAError && ex.type == "ErrorInvalidSyncStateData") {
        // Токен протух — следующий проход начнёт baseline заново.
        this.syncState = null;
        await this.storage.saveFolder(this).catch(() => null);
        return null;
      }
      throw ex;
    }
  }

  /** Заглушает уведомления папки на время синхронизации (парно с endObserverMute). */
  protected beginObserverMute(): void {
    if (this.observerMuteDepth++ === 0) {
      this.observerMuteOuter = this._muteObservers;
    }
    this._muteObservers = true;
  }

  /** Снимает заглушение этого прохода; при последнем — восстанавливает внешний уровень. */
  protected endObserverMute(): void {
    if (this.observerMuteDepth > 0) {
      this.observerMuteDepth--;
    }
    if (this.observerMuteDepth === 0) {
      this._muteObservers = this.observerMuteOuter;
    }
  }

  /**
   * Догружает непрочитанные письма, которые лежат за пределами локальной
   * страницы. Полный FindItem для большой папки слишком дорогой, но серверный
   * AQS-запрос `isread:false` позволяет получить именно нужные строки.
   * Явный вызов перед умным представлением «Непрочитанные» игнорирует cooldown
   * последней попытки: это действие пользователя, поэтому список должен
   * получить актуальные строки даже после неполного фонового ответа OWA.
   */
  async syncUnreadMessages(): Promise<boolean> {
    if (!this.id) {
      return false;
    }
    return trackMailSync(() => this.unreadFilterSyncRunOnce.runOnce(async () => {
      await this.readFolder();
      // Счётчик в дереве папок может быть старее Outlook: его обновление
      // происходит независимо от локального кеша заголовков. Перед умным
      // представлением запрашиваем свежие TotalCount/UnreadCount, чтобы
      // остановить AQS-догрузку на актуальном числе, а не на старом бейдже.
      try {
        await this.folderCountsChanged(true);
      } catch (ex) {
        // Обновление счётчика — вспомогательный шаг. Если сервер временно
        // недоступен, продолжаем с последним известным значением и не
        // скрываем уже доступные непрочитанные письма.
        this.account.handleBackgroundSyncError(ex);
      }
      await this.syncUnreadMessagesIfNeeded(true);
      return !this.unreadBehindServer();
    }));
  }

  protected async syncUnreadMessagesIfNeeded(force = false): Promise<ArrayColl<OWAEMail>> {
    // Ручное открытие фильтра должно проверять сервер даже тогда, когда
    // локальный кеш уже ошибочно считает все письма прочитанными. Именно в
    // этом состоянии ранее оставался только счётчик папки, а список был пуст.
    // Фоновый polling сохраняет прежний дешёвый short-circuit.
    if (!this.id || (!force && this.lastServerCountUnread == null) ||
        (!force && !this.unreadBehindServer())) {
      return new ArrayColl<OWAEMail>();
    }
    let now = Date.now();
    if (!force && !this.unreadSyncRunOnce.running && now - this.lastUnreadReconcileAt < kUnreadReconcileRetryMs) {
      return new ArrayColl<OWAEMail>();
    }
    if (!this.unreadSyncRunOnce.running) {
      this.lastUnreadReconcileAt = now;
    }
    try {
      return await this.unreadSyncRunOnce.runOnce(() => this.syncUnreadMessagesOnce());
    } catch (ex) {
      this.account.handleBackgroundSyncError(ex);
      return new ArrayColl<OWAEMail>();
    }
  }

  /** Постраничная реализация догрузки unread без удаления локальной истории. */
  protected async syncUnreadMessagesOnce(): Promise<ArrayColl<OWAEMail>> {
    let newMsgs = new ArrayColl<OWAEMail>();
    let unreadQuery = kUnreadAQSQuery;
    let legacyUnreadQueryTried = false;
    let request = owaFindMsgsByQueryRequest(this.id, unreadQuery, kMaxFetchCount);
    let pagesRead = 0;
    let firstPage = true;
    let paginationComplete = false;
    let headersIncomplete = false;
    let useDelegateContext = this.account.isDependentAccount && !!this.account.username;
    let changed = false;
    let seenPageSignatures = new Set<string>();
    let maxPages = this.maxUnreadFindItemPages();
    let usingUnreadQueryFromEnd = false;
    let usingFolderFallback = false;
    let folderFallbackFromEnd = false;
    let folderFallbackBeginningTried = false;
    let pendingResult: any | null = null;
    let explicitUnreadPageRetried = false;
    let resetUnreadPaging = (nextRequest: any, fromEnd: boolean): void => {
      request = nextRequest;
      request.Body.Paging.Offset = 0;
      pagesRead = 0;
      maxPages = this.maxUnreadFindItemPages();
      firstPage = true;
      paginationComplete = false;
      headersIncomplete = false;
      useDelegateContext = this.account.isDependentAccount && !!this.account.username;
      seenPageSignatures.clear();
      usingUnreadQueryFromEnd = fromEnd;
      usingFolderFallback = false;
    };
    let restartWithUnreadQueryFromEnd = (): void => {
      resetUnreadPaging(
        owaFindMsgsByQueryRequest(this.id, unreadQuery, kMaxFetchCount, true),
        true,
      );
    };
    let restartWithLegacyUnreadQuery = (): void => {
      legacyUnreadQueryTried = true;
      unreadQuery = kLegacyUnreadAQSQuery;
      resetUnreadPaging(
        owaFindMsgsByQueryRequest(this.id, unreadQuery, kMaxFetchCount),
        false,
      );
    };
    let restartWithFolderFallback = (fromEnd =
      this.account.isDependentAccount || this.account.hasSharedFolderRoot): void => {
      // Некоторые Exchange/OWA возвращают для AQS только
      // непрочитанные за текущий день и ошибочно помечают страницу последней.
      // Серверный UnreadCount тогда остаётся больше локального кеша. Переходим
      // на обычные отсортированные страницы папки и проверяем IsRead сами.
      request = owaFindMsgsInFolderRequest(
        this.id,
        kMaxFetchCount,
        true,
        fromEnd,
      );
      request.Body.Paging.Offset = 0;
      pagesRead = 0;
      // Не удерживаем глобальную синхронизацию полным обходом десятков тысяч
      // строк. До этого шага уже были проверены оба края AQS-выборки; обычный
      // FindItem остаётся ограниченным числом страниц и продолжится следующим
      // явным открытием/обновлением папки.
      maxPages = this.maxUnreadFindItemPages();
      firstPage = true;
      paginationComplete = false;
      headersIncomplete = false;
      useDelegateContext = this.account.isDependentAccount && !!this.account.username;
      seenPageSignatures.clear();
      usingUnreadQueryFromEnd = false;
      usingFolderFallback = true;
      folderFallbackFromEnd = fromEnd;
    };
    let restartWithFolderBeginning = (): boolean => {
      if (!usingFolderFallback || !folderFallbackFromEnd || folderFallbackBeginningTried) {
        return false;
      }
      // На некоторых shared/on-prem OWA BasePoint=End возвращает только
      // текущий индексированный срез или пустую страницу. Проверяем ту же
      // папку от начала с сортировкой по дате, чтобы старые unread не
      // оставались только в серверном счётчике.
      folderFallbackBeginningTried = true;
      restartWithFolderFallback(false);
      return true;
    };
    let restartAfterIncomplete = (filterWasIgnored = false): void => {
      if (!usingFolderFallback && !usingUnreadQueryFromEnd && !legacyUnreadQueryTried && !filterWasIgnored) {
        // Exchange EWS/AQS documents boolean values as `true`/`false`. Some
        // older OWA builds accept `isread:no`, but silently narrow that query
        // to the newest indexed slice. Try the documented form first and the
        // legacy spelling only when the first response is not authoritative.
        restartWithLegacyUnreadQuery();
      } else if (!usingFolderFallback && !usingUnreadQueryFromEnd && !filterWasIgnored) {
        restartWithUnreadQueryFromEnd();
      } else {
        restartWithFolderFallback();
      }
    };
    let hasUnsuppressedItem = (messages: any[]): boolean => messages.some(message => {
      let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
      return !!id && !this.deletions.has(id);
    });
    let hasUnreadItem = (messages: any[]): boolean => messages.some(message => {
      let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
      if (!id || this.deletions.has(id)) {
        return false;
      }
      if (!Object.prototype.hasOwnProperty.call(message, "IsRead")) {
        return true;
      }
      let value = message.IsRead;
      if (value && typeof value == "object" && "Value" in value) {
        value = value.Value;
      }
      return !sanitize.boolean(value, true);
    });
    let advanceRequestOffset = (response: any, pageLength: number): void => {
      let currentOffset = request.Body.Paging.Offset;
      let nextOffset = response?.RootFolder?.IndexedPagingOffset;
      if (typeof nextOffset == "number" && nextOffset > currentOffset) {
        request.Body.Paging.Offset = nextOffset;
      } else {
        request.Body.Paging.Offset += pageLength;
      }
    };

    while (pagesRead < maxPages) {
      pagesRead++;
      let result: any;
      if (pendingResult) {
        result = pendingResult;
        pendingResult = null;
      } else {
        try {
          result = useDelegateContext
            ? await this.callFolderDelegateOWA(request)
            : await this.callFolderSyncOWA(request);
        } catch (ex) {
          if (!usingFolderFallback && this.isUnreadQueryUnsupportedError(ex)) {
            if (!legacyUnreadQueryTried && !usingUnreadQueryFromEnd) {
              restartWithLegacyUnreadQuery();
              continue;
            }
            if (!usingFolderFallback) {
              // Если и каноническая, и legacy-форма не поддержаны, обычные
              // страницы папки всё равно позволяют проверить IsRead без AQS.
              restartWithFolderFallback();
              continue;
            }
          }
          if (!usingFolderFallback) {
            throw ex;
          }
          // Не превращаем необязательный fallback в ошибку открытия папки.
          // Сохраняем уже найденные строки и оставляем dirty для следующей
          // фоновой попытки, как и при неполном GetItem.
          headersIncomplete = true;
          break;
        }
      }
      let listedMessages = ensureArray(result?.RootFolder?.Items).slice();

      if (firstPage && this.account.isDependentAccount && this.account.username &&
          (!listedMessages.length || (this.unreadBehindServer() &&
            (!hasUnsuppressedItem(listedMessages) || !hasUnreadItem(listedMessages))))) {
        // Delegate-контекст обычно надёжнее для shared-папок, но после удаления
        // локального кеша некоторые Exchange возвращают в нём пустую страницу
        // или повторяют только что удалённые строки. В этом случае пробуем
        // явный mailbox, иначе счётчик остаётся ненулевым, а фильтр
        // «Непрочитанные» показывает пустой список.
        try {
          explicitUnreadPageRetried = true;
          let explicitResult = await this.callFolderExplicitOWA(request);
          let explicitMessages = ensureArray(explicitResult?.RootFolder?.Items).slice();
          if (hasUnsuppressedItem(explicitMessages) || (!listedMessages.length && explicitMessages.length)) {
            result = explicitResult;
            listedMessages = explicitMessages;
            useDelegateContext = false;
          } else {
            let delegateResult = await this.callFolderDelegateOWA(request);
            let delegateMessages = ensureArray(delegateResult?.RootFolder?.Items).slice();
            if (delegateMessages.length) {
              result = delegateResult;
              listedMessages = delegateMessages;
              useDelegateContext = true;
            }
          }
        } catch (ex) {
          if (!(ex instanceof OWAError && ex.isSessionLimit)) {
            this.account.handleBackgroundSyncError(ex);
          }
        }
      }

      if (!listedMessages.length) {
        if (!usingFolderFallback && this.unreadBehindServer()) {
          restartAfterIncomplete();
          continue;
        }
        if (this.unreadBehindServer() && restartWithFolderBeginning()) {
          continue;
        }
        paginationComplete = true;
        break;
      }

      let pageSignature = listedMessages
        .map(message => sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, ""))
        .filter(Boolean)
        .join("\u0000");
      if (pageSignature && seenPageSignatures.has(pageSignature)) {
        if (this.unreadBehindServer() && restartWithFolderBeginning()) {
          continue;
        }
        headersIncomplete = true;
        break;
      }
      if (pageSignature) {
        seenPageSignatures.add(pageSignature);
      }

      // Некоторые локальные OWA-серверы молча игнорируют QueryString. Не
      // добавляем прочитанные письма в сверку unread и сразу останавливаемся,
      // если ответ доказывает, что фильтр был проигнорирован.
      let unreadItems = listedMessages.filter(message => {
        if (!Object.prototype.hasOwnProperty.call(message, "IsRead")) {
          return true;
        }
        let value = message.IsRead;
        if (value && typeof value == "object" && "Value" in value) {
          value = value.Value;
        }
        return !sanitize.boolean(value, true);
      });
      if (!unreadItems.length && listedMessages.some(message =>
        Object.prototype.hasOwnProperty.call(message, "IsRead"))) {
        if (!usingFolderFallback && this.unreadBehindServer()) {
          // Наличие только прочитанных элементов доказывает, что сервер
          // проигнорировал AQS. В этом случае второй AQS-запрос бессмысленен.
          restartAfterIncomplete(true);
          continue;
        }
        if (usingFolderFallback && this.unreadBehindServer()) {
          // При обычном FindItem первая страница shared-папки может содержать
          // только прочитанные письма, тогда как старые unread находятся на
          // следующей странице. Не объявляем выборку завершённой по такой
          // странице: иначе счётчик остаётся ненулевым, а фильтр unread пуст.
          if (restartWithFolderBeginning()) {
            continue;
          }
          headersIncomplete = true;
          advanceRequestOffset(result, listedMessages.length);
          firstPage = false;
          continue;
        }
        headersIncomplete = true;
        paginationComplete = true;
        break;
      }

      let newMessageIDs: string[] = [];
      for (let message of unreadItems) {
        let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
        if (!id || this.deletions.has(id)) {
          continue;
        }
        let email = this.getEmailByItemID(id);
        if (email) {
          // QueryString `isread:false`/`isread:no` is already an authoritative
          // when this OWA endpoint omits the IsRead property from FindItem.
          // Keep the same proof when updating a header already in the cache.
          let unreadMessage = Object.prototype.hasOwnProperty.call(message, "IsRead")
            ? message
            : { ...message, IsRead: false };
          if (email.setFlags(unreadMessage, "list")) {
            await this.persistEmailFlags(email);
            changed = true;
          }
        } else {
          newMessageIDs.push(id);
        }
      }

      let newMsgsInPage = await this.getNewMessageHeaders(
        newMessageIDs,
        false,
        useDelegateContext,
      );
      let loadedHeaderIDs = new Set(newMsgsInPage.contents
        .map(message => message.itemID)
        .filter((itemID): itemID is string => !!itemID));
      let missingHeaderIDs = newMessageIDs.filter(itemID =>
        !loadedHeaderIDs.has(itemID) && !this.getEmailByItemID(itemID));
      if (missingHeaderIDs.length && firstPage && useDelegateContext && !explicitUnreadPageRetried) {
        // После удаления локального кеша delegate FindItem иногда отдаёт
        // устаревшие ItemId: сам счётчик остаётся правильным, но GetItem в
        // обоих контекстах не находит эти строки. Повторяем первую страницу
        // через explicit mailbox, где Exchange обычно возвращает актуальные
        // ItemId. Результат складываем в очередь, чтобы не терять текущий
        // проход и не делать повторный сетевой запрос той же страницы.
        explicitUnreadPageRetried = true;
        try {
          let explicitResult = await this.callFolderExplicitOWA(request);
          let explicitMessages = ensureArray(explicitResult?.RootFolder?.Items).slice();
          if (hasUnreadItem(explicitMessages)) {
            pendingResult = explicitResult;
            useDelegateContext = false;
            if (pageSignature) {
              seenPageSignatures.delete(pageSignature);
            }
            pagesRead--;
            continue;
          }
        } catch (ex) {
          if (!(ex instanceof OWAError && ex.isSessionLimit)) {
            this.account.handleBackgroundSyncError(ex);
          }
        }
      }
      if (missingHeaderIDs.length) {
        headersIncomplete = true;
      }
      if (newMsgsInPage.hasItems) {
        newMsgs.addAll(newMsgsInPage);
        this.addMessagesIfAbsent(newMsgsInPage);
        changed = true;
      }

      advanceRequestOffset(result, listedMessages.length);

      let includesLast = result?.RootFolder?.IncludesLastItemInRange;
      if (includesLast === true || includesLast === "true") {
        if (!usingFolderFallback && this.unreadBehindServer()) {
          restartAfterIncomplete();
          continue;
        }
        // Некоторые OWA уже на первой обычной странице возвращают
        // IncludesLastItemInRange=true, хотя страница ограничена только
        // текущим днём. Пока серверный unread-счётчик не подтверждён
        // найденными строками, продолжаем с новым Offset.
        if (usingFolderFallback && this.unreadBehindServer()) {
          if (restartWithFolderBeginning()) {
            continue;
          }
          firstPage = false;
          continue;
        }
        paginationComplete = true;
        break;
      }
      let totalCount = Number(result?.RootFolder?.TotalItemsInView);
      if (Number.isFinite(totalCount) && request.Body.Paging.Offset >= totalCount) {
        if (!usingFolderFallback && this.unreadBehindServer()) {
          restartAfterIncomplete();
          continue;
        }
        if (usingFolderFallback && this.unreadBehindServer()) {
          if (restartWithFolderBeginning()) {
            continue;
          }
          firstPage = false;
          continue;
        }
        paginationComplete = true;
        break;
      }
      if (listedMessages.length < kMaxFetchCount && includesLast !== false && includesLast !== "false") {
        if (!usingFolderFallback && this.unreadBehindServer()) {
          restartAfterIncomplete();
          continue;
        }
        if (usingFolderFallback && this.unreadBehindServer()) {
          if (restartWithFolderBeginning()) {
            continue;
          }
          firstPage = false;
          continue;
        }
        paginationComplete = true;
        break;
      }
      if (!this.unreadBehindServer()) {
        paginationComplete = true;
        break;
      }
      if (pagesRead >= maxPages && !usingFolderFallback) {
        // Некоторые серверы не выставляют ни IncludesLastItemInRange, ни
        // корректный TotalItemsInView для AQS. Исчерпание ограниченного окна
        // тоже означает, что нужно проверить противоположный край, а не
        // оставлять старые непрочитанные только в серверном счётчике.
        restartAfterIncomplete();
        continue;
      }
      if (pagesRead >= maxPages && usingFolderFallback && restartWithFolderBeginning()) {
        continue;
      }
      firstPage = false;
    }

    if (!paginationComplete) {
      headersIncomplete = true;
    }
    if (headersIncomplete || this.unreadBehindServer()) {
      this.dirty = true;
    }
    if (changed) {
      this.refreshMessageContacts();
      this.notifyObservers();
    }
    // Это догрузка заголовков для уже существующих непрочитанных писем, а не
    // поток новых писем. Не скачиваем MIME всех найденных сообщений: тело
    // будет загружено штатно при открытии конкретного письма.
    return newMsgs;
  }

  /** Немедленно публикует локальное действие пользователя, даже если
   * параллельная фоновая синхронизация временно приглушила уведомления. */
  notifyLocalMutationImmediately(): void {
    let wasMuted = this._muteObservers;
    this._muteObservers = false;
    try {
      this.notifyObservers();
    } finally {
      this._muteObservers = wasMuted;
    }
  }

  /**
   * Быстрый путь после обновления счётчика или пока папка открыта.
   * Exchange может вернуть новый счётчик раньше соответствующего заголовка,
   * поэтому счётчик и строки публикуются только после завершения прохода.
   */
  async syncRecentArrivals(background = false): Promise<ArrayColl<OWAEMail>> {
    let sync = () => this.syncRecentArrivalsUntracked(background);
    return background ? sync() : trackMailSync(sync);
  }

  private async syncRecentArrivalsUntracked(background = false): Promise<ArrayColl<OWAEMail>> {
    return this.recentSyncRunOnce.runOnce(async () => {
      this.beginObserverMute();
      let completed = false;
      try {
        let messages = new ArrayColl<OWAEMail>();
        let isSharedOrDependent = this.account.isDependentAccount || this.account.hasSharedFolderRoot;
        for (let retry = 0; ; retry++) {
          let synced = await this.syncRecentArrivalsOnce(background);
          messages.addAll(synced);
          if (synced.hasItems && this.observerMuteDepth === 1 && !this.observerMuteOuter) {
            // Единственный заглушающий — этот проход: публикуем строки сразу,
            // не дожидаясь конца повторов.
            this.endObserverMute();
            try {
              this.notifyObservers();
            } finally {
              this.beginObserverMute();
            }
          }
          if (!this.recentSyncPending && !this.isBehindServer() && !this.unreadChaseActive() &&
              !this.needsSmallFolderUnreadReconcile()) {
            break;
          }
          if (isSharedOrDependent && (retry >= 1 || synced.hasItems)) {
            break;
          }
          // В большой общей папке Exchange может обновить счётчик раньше
          // соответствующих заголовков. Пока активно окно свежего роста
          // unread, короткие повторные попытки добирают строки быстрой
          // страницей; догонять устаревший бейдж полным обходом нельзя.
          if (retry >= 1 && !this.unreadChaseActive()) {
            break;
          }
          let delaySeconds = kServerCountSyncRetryDelaysSeconds[retry];
          if (delaySeconds == null) {
            break;
          }
          this.endObserverMute();
          try {
            await sleep(delaySeconds);
          } finally {
            this.beginObserverMute();
          }
        }
        completed = true;
        return messages;
      } finally {
        this.endObserverMute();
        if (completed && !this._muteObservers) {
          this.notifyObservers();
        }
      }
    });
  }

  /** Догружает заголовки текущего дня для большой открытой папки. */
  async syncRecentDayMessages(background = false): Promise<void> {
    if (!this.id || this.countTotal <= kMaxFetchCount) {
      return;
    }
    let stopBefore = this.recentDayStart();
    let dayKey = this.recentDayKey(stopBefore);
    if (this.recentDaySyncOffsetKey != dayKey) {
      this.recentDaySyncOffsetKey = dayKey;
      this.recentDaySyncOffset = 0;
      this.recentDaySyncAttemptAt = 0;
      this.recentDaySyncAttemptKey = null;
      this.recentDaySyncUseQuery = true;
      this.recentDaySyncQueryKey = dayKey;
      this.recentDaySyncLastPageSignature = null;
      this.recentDaySyncPageRepeated = false;
      this.recentDaySyncSawCurrentDay = false;
      this.recentDaySyncSawAnyCurrentDay = false;
      this.recentDaySyncSawMessages = false;
      this.recentDaySyncAlternateAttempted = false;
      this.recentDaySyncQueryExhausted = false;
    }
    if (this.recentDaySyncCompletedKey == dayKey) {
      return;
    }
    let running = this.recentDaySyncRunOnce.running;
    if (running) {
      return running;
    }
    let now = Date.now();
    if (this.recentDaySyncAttemptKey == dayKey &&
        this.recentDaySyncAttemptOffset == this.recentDaySyncOffset &&
        now - this.recentDaySyncAttemptAt < kRecentDaySyncRetryMs) {
      return;
    }
    let startOffset = this.recentDaySyncOffset;
    this.recentDaySyncAttemptKey = dayKey;
    this.recentDaySyncAttemptOffset = startOffset;
    this.recentDaySyncAttemptAt = now;
    let sync = this.recentDaySyncRunOnce.runOnce(async () => {
      if (this.recentDaySyncCompletedKey == dayKey) {
        return;
      }
      if (this.recentDaySyncQueryKey != dayKey) {
        this.recentDaySyncQueryKey = dayKey;
        this.recentDaySyncUseQuery = true;
        this.recentDaySyncLastPageSignature = null;
        this.recentDaySyncSawCurrentDay = false;
        this.recentDaySyncSawAnyCurrentDay = false;
        this.recentDaySyncSawMessages = false;
        this.recentDaySyncAlternateAttempted = false;
        this.recentDaySyncQueryExhausted = false;
      }
      let query = this.recentDaySyncUseQuery ? kRecentDayQuery : undefined;
      // После исчерпания AQS начинаем обычный проход с начала с явной
      // сортировкой по DateTimeReceived: этот режим не ограничен лимитом
      // полнотекстового поиска. Режим BasePoint=End оставляем fallback-ом
      // только для прямого обычного прохода, если сервер не поддержал сортировку.
      let fromEnd = this.recentDaySyncUseQuery
        ? undefined
        : !this.recentDaySyncQueryExhausted &&
          !this.recentDaySyncAlternateAttempted && this.account.isDependentAccount;
      this.recentDaySyncPageRepeated = false;
      this.recentDaySyncSawCurrentDay = false;
      // Загружаем только заголовки от текущего момента до 00:00. Полный
      // 12-тысячный архив не нужен для отображения сегодняшней группы.
      try {
        await this.listMessages(
          true,
          true,
          undefined,
          stopBefore,
          startOffset,
          background ? kRecentDayBackgroundPages : kRecentDayFindItemPages,
          query,
          fromEnd,
        );
      } catch (ex) {
        if (!query || !this.isRecentDayQueryUnsupportedError(ex)) {
          throw ex;
        }
        // Этот сервер отвергает именно AQS-вариант FindItem. Не повторяем
        // заведомо несовместимый запрос каждые 15 секунд: продолжаем тем же
        // штатным постраничным FindItem без фильтра, сохраняя загруженные
        // ранее строки и не показывая ошибку пользователю.
        this.recentDaySyncUseQuery = false;
        this.recentDaySyncQueryExhausted = true;
        this.recentDaySyncOffset = 0;
        this.recentDaySyncCompletedKey = null;
        this.recentDaySyncLastPageSignature = null;
        this.recentDaySyncPageRepeated = false;
        this.recentDaySyncSawCurrentDay = false;
        this.recentDaySyncSawAnyCurrentDay = false;
        this.recentDaySyncSawMessages = false;
        this.recentDaySyncAlternateAttempted = false;
        await this.listMessages(
          true,
          true,
          undefined,
          stopBefore,
          0,
          background ? kRecentDayBackgroundPages : kRecentDayFindItemPages,
          undefined,
          false,
        );
      }
      // Некоторые OWA-серверы молча возвращают пустой ответ на AQS
      // `received:today`, хотя в Outlook письма за текущий день есть. Пустая
      // первая страница не доказывает отсутствие писем: один раз проверяем
      // тот же диапазон обычным сортированным FindItem.
      let queryReturnedEmptyFirstPage = startOffset == 0 &&
        !this.recentDaySyncSawMessages &&
        this.recentDaySyncOffset == startOffset;
      // На части on-prem/shared серверов QueryString молча игнорируется, а
      // сортировка выдачи при этом остаётся старой. Если первый ответ не
      // содержит ни одного письма текущего дня, такой ответ нельзя принимать
      // за границу 00:00 — повторяем проход штатным shared-путём от конца.
      // То же относится к повтору страницы: иначе Offset растёт, а UI навсегда
      // остаётся на первом загруженном фрагменте.
      if (this.recentDaySyncUseQuery &&
          (this.recentDaySyncPageRepeated || this.recentDaySyncQueryExhausted ||
           queryReturnedEmptyFirstPage ||
           startOffset == 0 && !this.recentDaySyncSawCurrentDay &&
             this.recentDaySyncSawMessages && this.recentDaySyncOffset > startOffset)) {
        this.recentDaySyncUseQuery = false;
        this.recentDaySyncOffset = 0;
        this.recentDaySyncCompletedKey = null;
        this.recentDaySyncLastPageSignature = null;
        this.recentDaySyncPageRepeated = false;
        this.recentDaySyncSawCurrentDay = false;
        this.recentDaySyncSawAnyCurrentDay = false;
        this.recentDaySyncSawMessages = false;
        this.recentDaySyncAlternateAttempted = false;
        await this.listMessages(
          true,
          true,
          undefined,
          stopBefore,
          0,
          background ? kRecentDayBackgroundPages : kRecentDayFindItemPages,
          undefined,
          false,
        );
      }
      // В shared-папке сортировка по DateTimeReceived иногда не применяется.
      // Если обычный проход от начала не нашёл текущий день, один раз пробуем
      // совместимый BasePoint=End, не принимая старую страницу за границу дня.
      if (!this.recentDaySyncUseQuery &&
          !this.recentDaySyncAlternateAttempted &&
          !this.recentDaySyncSawAnyCurrentDay &&
          this.recentDaySyncSawMessages) {
        this.recentDaySyncAlternateAttempted = true;
        this.recentDaySyncOffset = 0;
        this.recentDaySyncCompletedKey = null;
        this.recentDaySyncLastPageSignature = null;
        this.recentDaySyncPageRepeated = false;
        this.recentDaySyncSawCurrentDay = false;
        this.recentDaySyncSawMessages = false;
        await this.listMessages(
          true,
          true,
          undefined,
          stopBefore,
          0,
          background ? kRecentDayBackgroundPages : kRecentDayFindItemPages,
          undefined,
          this.recentDaySyncQueryExhausted && this.account.isDependentAccount,
        );
      }
    });
    try {
      await (background ? sync : trackMailSync(() => sync));
    } catch (ex) {
      if (background) {
        this.scheduleRecentDaySyncContinuation(dayKey, kRecentDaySyncRetryMs);
      }
      throw ex;
    }
    if (this.recentDaySyncCompletedKey == dayKey) {
      if (this.recentDaySyncContinuationTimer) {
        clearTimeout(this.recentDaySyncContinuationTimer);
        this.recentDaySyncContinuationTimer = null;
      }
      return;
    }
    if (this.recentDaySyncOffset > startOffset) {
      // Прогресс был: не применяем пятиминутный cooldown к следующему шагу.
      this.recentDaySyncAttemptAt = 0;
    } else if (background) {
      // Пустой или временно неполный ответ OWA не должен оставлять догрузку
      // без следующей попытки до следующего ручного открытия папки.
      this.scheduleRecentDaySyncContinuation(dayKey, kRecentDaySyncRetryMs);
    }
  }

  protected scheduleRecentDaySyncContinuation(
    dayKey: string,
    delayMs = kRecentDayContinuationDelayMs,
  ): void {
    if (this.recentDaySyncContinuationTimer || this.recentDaySyncCompletedKey == dayKey) {
      return;
    }
    this.recentDaySyncContinuationTimer = setTimeout(() => {
      this.recentDaySyncContinuationTimer = null;
      if (this.recentDaySyncOffsetKey != dayKey || this.recentDaySyncCompletedKey == dayKey) {
        return;
      }
      this.syncRecentDayMessagesInBackground();
    }, delayMs);
  }

  /** Запускает догрузку текущего дня без блокировки открытия папки и спиннера. */
  syncRecentDayMessagesInBackground(): void {
    void this.recentDayBackgroundPumpRunOnce.runOnce(async () => {
      for (;;) {
        let offsetBefore = this.recentDaySyncOffset;
        await this.syncRecentDayMessages(true);
        let stopBefore = this.recentDayStart();
        let dayKey = this.recentDayKey(stopBefore);
        if (this.recentDaySyncCompletedKey == dayKey ||
            this.recentDaySyncOffset <= offsetBefore) {
          return;
        }
        await sleep(kRecentDayContinuationDelayMs / 1000);
      }
    }).catch(ex => this.account.handleBackgroundSyncError(ex));
  }

  /**
   * Обновляет серверный счётчик открытой папки и при необходимости её строки.
   * Переключение профиля раньше неявно запускало именно такой полный проход,
   * из-за чего обычная открытая папка могла оставаться на старом кеше.
   */
  async refreshOpenFolder(background = false): Promise<void> {
    let refresh = () => this.refreshOpenFolderUntracked(background);
    return background ? refresh() : trackMailSync(refresh);
  }

  private async refreshOpenFolderUntracked(background = false): Promise<void> {
    if (this.openFolderRefreshPromise) {
      return this.openFolderRefreshPromise;
    }
    let refresh = (async () => {
      let countsChanged = await this.folderCountsChanged(true);
      await this.reconcileCachedUnreadReadStates();
      if (countsChanged || this.needsGeneralRefresh()) {
        this.lastOpenFolderRecentRefreshAt = Date.now();
        await this.syncRecentArrivals(background);
        if (this.unreadBehindServer()) {
          await this.syncUnreadMessagesIfNeeded();
        }
      } else if (this.unreadBehindServer()) {
        // Неполный локальный кеш — это не повод запускать общий delta/FindItem
        // проход каждые 2–3 секунды. Догружаем только unread и соблюдаем
        // cooldown, чтобы открытая папка не удерживала спиннер бесконечно.
        await this.syncUnreadMessagesIfNeeded();
      } else {
        let now = Date.now();
        if (this.lastOpenFolderRecentRefreshAt == null ||
            now - this.lastOpenFolderRecentRefreshAt >= kOpenFolderRecentRefreshMs) {
          // GetFolder может отставать от FindItem или не менять счётчики при
          // появлении строк. Проверяем последнюю страницу напрямую, чтобы
          // открытый список не зависел от бейджа или переключения профиля.
          this.lastOpenFolderRecentRefreshAt = now;
          let messages = await this.listMessages(true, true);
          await this.finishNewMessages(messages, true);
        }
      }
    })();
    this.openFolderRefreshPromise = refresh;
    try {
      await refresh;
    } finally {
      if (this.openFolderRefreshPromise === refresh) {
        this.openFolderRefreshPromise = null;
      }
    }
  }

  /** Выполняет один проход быстрой синхронизации. */
  protected async syncRecentArrivalsOnce(background = false): Promise<ArrayColl<OWAEMail>> {
    this.recentSyncPending = false;
    await this.readFolder();
    this.dedupeMessagesByItemID();
    let completed = false;
    try {
      let messages = new ArrayColl<OWAEMail>();
      // Дельта — основной инкрементальный источник: Create/ReadFlag/Delete
      // события дешевле и точнее любых догадок по счётчикам. Сбой дельты не
      // должен срывать сам проход: дальше работают FindItem-пути.
      let delta: ArrayColl<OWAEMail> | null = null;
      try {
        delta = await this.deltaSyncFolder();
      } catch (ex) {
        this.account.handleBackgroundSyncError(ex);
      }
      if (delta?.hasItems) {
        messages.addAll(delta);
        void this.finishNewMessages(delta, true);
      }
      // Проверка истории идёт в фоне: на первом проходе после долгого
      // перерыва она читает десятки страниц и не должна держать кнопку
      // «Получить почту» и спиннер списка.
      void this.verifyRecentHistory()
        .then(found => found.hasItems ? this.finishNewMessages(found, true) : found)
        .catch(ex => this.account.handleBackgroundSyncError(ex));
      if (this.needsFullReconcile()) {
        // После уменьшения TotalCount или при лишних локальных строках
        // нужна полная сверка списка.
        messages.addAll(await this.listMessages(false, true) as ArrayColl<OWAEMail>);
      } else if (this.needsSmallFolderUnreadReconcile()) {
        // Маленькая папка: одна авторитетная страница дешевле и точнее догона
        // недавних страниц, и сразу закрывает расхождение бейджа со строками.
        messages.addAll(await this.listMessages(false, true) as ArrayColl<OWAEMail>);
      } else if (this.isBehindServer() || this.unreadChaseActive()) {
        let newMessages = background
          ? await this.getNewMessagesUntracked(true)
          : await this.getNewMessages(true);
        messages.addAll(newMessages as ArrayColl<OWAEMail>);
      }
      completed = true;
      return messages;
    } finally {
      if (completed) {
        this.completeInitialSync();
        this.backfillMessageActionFlags();
      }
    }
  }

  /**
   * Закрывает пропуски между свежими письмами и старым кешем.
   *
   * Быстрые пути синхронизации читают только первую страницу новых писем и
   * текущий день. Если приложение долго не запускалось, а дельта на старте
   * сорвалась, письма за промежуток не попадали в кеш никогда. Здесь FindItem
   * идёт от новых писем к старым до сохранённой границы `historyVerifiedUntil`
   * и догружает отсутствующие заголовки. Граница сдвигается только после
   * полного прохода без ошибок, поэтому прерванная проверка продолжится.
   */
  async verifyRecentHistory(force = false): Promise<ArrayColl<OWAEMail>> {
    let empty = new ArrayColl<OWAEMail>();
    if (!this.id || !this.account.isLoggedIn || !this.messages.hasItems) {
      // Пустую папку заполняет первичная синхронизация, а без входа запросы невозможны.
      return empty;
    }
    let now = Date.now();
    if (!force && now - this.historyVerifyAttemptAt < kHistoryVerifyIntervalMs) {
      return empty;
    }
    this.historyVerifyAttemptAt = now;
    return await this.historyVerifyRunOnce.runOnce(() => this.verifyRecentHistoryOnce());
  }

  protected async verifyRecentHistoryOnce(): Promise<ArrayColl<OWAEMail>> {
    await this.readFolder();
    let found = new ArrayColl<OWAEMail>();
    let passStartedAt = Date.now();
    let boundary = (this.historyVerifiedUntil ?? passStartedAt - kHistoryVerifyInitialWindowMs) -
      kHistoryVerifyOverlapMs;
    let request = owaFindMsgsInFolderRequest(this.id, kMaxFetchCount, true, this.account.isDependentAccount);
    let startOffset = this.historyVerifyResumeOffset;
    request.Body.Paging.Offset = startOffset;
    let reachedBoundary = false;
    let complete = true;
    let seenPageSignatures = new Set<string>();
    for (let page = 0; page < kHistoryVerifyPagesPerPass; page++) {
      let result = await this.callFolderSyncOWA(request);
      let items = ensureArray(result?.RootFolder?.Items);
      if (!items.length) {
        // Конец папки: старше ничего нет, значит промежуток проверен целиком.
        reachedBoundary = true;
        break;
      }
      let signature = items
        .map(item => sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, ""))
        .join("\u0000");
      if (seenPageSignatures.has(signature)) {
        // Некоторые Exchange отдают одну и ту же страницу при любом Offset.
        // Дальше идти бессмысленно, а граница остаётся прежней.
        complete = false;
        break;
      }
      seenPageSignatures.add(signature);
      let missingIDs: string[] = [];
      let allOlder = true;
      for (let item of items) {
        let received = dateFromOWAListItem(item);
        if (received == null || received.getTime() >= boundary) {
          allOlder = false;
        }
        let id = sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "");
        if (id && !this.deletions.has(id) && !this.getEmailByItemID(id)) {
          missingIDs.push(id);
        }
      }
      if (missingIDs.length) {
        let loaded = await this.getNewMessageHeaders(missingIDs);
        for (let email of loaded) {
          // Это догрузка прошлого, а не новая почта: без уведомлений и бейджа «новые».
          email.isNewArrived = false;
        }
        this.addMessagesIfAbsent(loaded);
        found.addAll(loaded);
        if (missingIDs.some(id => !this.deletions.has(id) && !this.getEmailByItemID(id))) {
          complete = false;
        }
      }
      request.Body.Paging.Offset += items.length;
      if (allOlder) {
        reachedBoundary = true;
        break;
      }
    }
    if (found.hasItems) {
      this.refreshMessageContacts();
      this.notifyObservers();
    }
    if (reachedBoundary && complete) {
      this.historyVerifiedUntil = passStartedAt;
      this.historyVerifyResumeOffset = 0;
      await this.storage.saveFolderProperties(this);
    } else if (!reachedBoundary && complete) {
      // Лимит страниц за проход. Новые письма сдвигают выдачу вниз, поэтому
      // следующий проход начинает на страницу раньше и перекрывает стык.
      this.historyVerifyResumeOffset = Math.max(0, request.Body.Paging.Offset - kMaxFetchCount);
    } else {
      this.historyVerifyResumeOffset = 0;
    }
    return found;
  }

  /** Сколько писем папки есть на сервере, но ещё нет в локальном кеше. */
  protected olderHistoryGap(): number {
    return Math.max(0, this.countTotal - this.messages.length);
  }

  /** Нужна ли догрузка старой истории: кеш отстаёт от счётчика сервера.
   * Быстрые пути синхронизации и проверка истории читают только свежие
   * страницы, поэтому без этого обхода большая папка (например, сетевой
   * архив на 20 000+ писем) навсегда оставалась на первой тысяче строк. */
  needsOlderHistorySync(): boolean {
    if (!this.id || !this.account.isLoggedIn || this.messages.isEmpty) {
      // Пустую папку заполняет первичная синхронизация.
      return false;
    }
    if (Date.now() < this.olderHistoryNextAttemptAt) {
      return false;
    }
    // Расхождение меньше страницы закрывают быстрые пути (дельта, свежая
    // страница, unread): иначе каждое новое письмо запускало бы полный обход.
    return this.olderHistoryGap() - (this.olderHistoryCompletedGap ?? 0) >= kMaxFetchCount;
  }

  /**
   * Догружает в фоне заголовки, которых нет в кеше, постранично от новых
   * писем к старым. Шаги идут строго последовательно с паузой, без шторма
   * запросов; каждый шаг сразу добавляет строки в список и сохраняет их в БД.
   * @param shouldContinue Останавливает обход, например, когда пользователь
   *   ушёл из папки. Прерванный обход продолжится с сохранённого смещения.
   */
  syncOlderHistoryInBackground(shouldContinue: () => boolean = () => true): void {
    if (this.olderHistoryPumpRunOnce.running || !this.needsOlderHistorySync()) {
      return;
    }
    void this.olderHistoryPumpRunOnce.runOnce(async () => {
      try {
        while (shouldContinue() && this.account.isLoggedIn) {
          let finished = await this.syncOlderHistoryPass();
          if (finished) {
            return;
          }
          await sleep(kOlderHistoryContinuationDelayMs / 1000);
        }
      } catch (ex) {
        this.olderHistoryNextAttemptAt = Date.now() + kOlderHistoryRetryMs;
        throw ex;
      }
    }).catch(ex => {
      if (!(ex instanceof OWAError && ex.isSessionLimit)) {
        this.account.handleBackgroundSyncError(ex);
      }
    });
  }

  /**
   * Пустая или повторная страница на смещении `offset` ещё не значит, что
   * обход дошёл до конца папки: Explicit Logon и часть Exchange обрывают
   * выдачу раньше. Конец доказан, только когда смещение дошло до числа
   * писем на сервере (с запасом в страницу на одновременные удаления).
   */
  protected olderHistoryEndedEarly(offset: number, result: any): boolean {
    let viewTotal = Number(result?.RootFolder?.TotalItemsInView);
    let serverTotal = Number.isFinite(viewTotal) && viewTotal > 0
      ? Math.max(viewTotal, this.countTotal)
      : this.countTotal;
    return offset + kMaxFetchCount < serverTotal;
  }

  /** Один шаг догрузки старой истории.
   * @returns true, если обход дошёл до конца папки или продолжать бессмысленно */
  protected async syncOlderHistoryPass(): Promise<boolean> {
    await this.readFolder();
    let found = new ArrayColl<OWAEMail>();
    let finished = false;
    /** Обход действительно дошёл до конца папки, а не оборвался раньше */
    let reachedEnd = false;
    let lock = await this.listMessagesLock.lock();
    try {
      let request = this.olderHistoryViaDelegate
        ? owaFindMsgsInFolderRequest(this.id, kMaxFetchCount, true)
        : owaFindMsgsInFolderRequest(this.id, kMaxFetchCount, true, this.account.isDependentAccount);
      request.Body.Paging.Offset = this.olderHistoryResumeOffset;
      let previousSignature: string | null = null;
      for (let page = 0; page < kOlderHistoryPagesPerPass; page++) {
        let result = this.olderHistoryViaDelegate
          ? await this.callFolderDelegateOWA(request)
          : await this.callFolderSyncOWA(request);
        let items = ensureArray(result?.RootFolder?.Items);
        let signature = items
          .map(item => sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, ""))
          .join("\u0000");
        let pageRepeated = items.length > 0 && signature == previousSignature;
        if ((!items.length || pageRepeated) && this.olderHistoryEndedEarly(request.Body.Paging.Offset, result)) {
          if (this.account.isDependentAccount && !this.olderHistoryViaDelegate) {
            // Explicit Logon общего ящика отдаёт пустую или одну и ту же
            // страницу для папок его сетевого архива, хотя письма там есть.
            // Как и listMessages(), перечитываем в delegate-контексте — тем же
            // смещением, но с явной сортировкой от новых писем к старым.
            this.olderHistoryViaDelegate = true;
            let offset = request.Body.Paging.Offset;
            request = owaFindMsgsInFolderRequest(this.id, kMaxFetchCount, true);
            request.Body.Paging.Offset = offset;
            previousSignature = null;
            continue;
          }
          // Обход оборвался внутри папки: это не конец истории. Итог не
          // запоминаем, иначе догрузка не запустилась бы больше никогда.
          finished = true;
          break;
        }
        if (!items.length || pageRepeated) {
          // Конец папки (или повтор последней страницы на её конце)
          finished = true;
          reachedEnd = true;
          break;
        }
        previousSignature = signature;
        let missingIDs: string[] = [];
        for (let item of items) {
          let id = sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "");
          if (id && !this.deletions.has(id) && !this.getEmailByItemID(id)) {
            missingIDs.push(id);
          }
        }
        if (missingIDs.length) {
          let loaded = await this.getNewMessageHeaders(missingIDs);
          for (let email of loaded) {
            // Это догрузка прошлого, а не новая почта: без уведомлений и бейджа «новые».
            email.isNewArrived = false;
          }
          this.addMessagesIfAbsent(loaded);
          found.addAll(loaded);
        }
        request.Body.Paging.Offset += items.length;
        if (result?.RootFolder?.IncludesLastItemInRange === true &&
            !this.olderHistoryEndedEarly(request.Body.Paging.Offset, result)) {
          // Признаку внутри папки не верим (BasePoint=End ставит его рано):
          // следующая страница сама покажет, есть ли письма дальше.
          finished = true;
          reachedEnd = true;
          break;
        }
      }
      if (!finished && this.olderHistoryGap() == 0) {
        // Кеш догнал счётчик сервера: остаток папки уже загружен.
        finished = true;
        reachedEnd = true;
      }
      if (finished) {
        this.olderHistoryNextAttemptAt = Date.now() + kOlderHistoryRetryMs;
        if (reachedEnd) {
          this.olderHistoryResumeOffset = 0;
          this.olderHistoryCompletedGap = this.olderHistoryGap();
        } else {
          // Повтор продолжит с места обрыва, а не перечитает пройденное
          this.olderHistoryResumeOffset = Math.max(0, request.Body.Paging.Offset - kMaxFetchCount);
        }
      } else {
        // Новые письма сдвигают выдачу вниз, поэтому следующий шаг начинает
        // на страницу раньше и перекрывает стык.
        this.olderHistoryResumeOffset = Math.max(0, request.Body.Paging.Offset - kMaxFetchCount);
      }
    } finally {
      lock.release();
    }
    if (found.hasItems) {
      this.refreshMessageContacts();
      this.notifyObservers();
    }
    await this.storage.saveFolderProperties(this);
    return finished;
  }

  fromExtraJSON(json: any) {
    super.fromExtraJSON(json);
    let verifiedUntil = Number(json?.historyVerifiedUntil);
    this.historyVerifiedUntil = Number.isFinite(verifiedUntil) && verifiedUntil > 0 ? verifiedUntil : null;
    let resumeOffset = Number(json?.olderHistoryResumeOffset);
    this.olderHistoryResumeOffset = Number.isInteger(resumeOffset) && resumeOffset > 0 ? resumeOffset : 0;
    let completedGap = Number(json?.olderHistoryCompletedGap);
    // Итог без версии записан обходом, который принимал обрыв выдачи
    // (пустую страницу Explicit Logon) за конец папки: ему не верим.
    this.olderHistoryCompletedGap = json?.olderHistoryCompletedGap != null &&
      json?.olderHistoryWalkVersion == kOlderHistoryWalkVersion &&
      Number.isInteger(completedGap) && completedGap >= 0 ? completedGap : null;
  }

  toExtraJSON(): any {
    let json = super.toExtraJSON();
    if (this.historyVerifiedUntil != null) {
      json.historyVerifiedUntil = this.historyVerifiedUntil;
    }
    if (this.olderHistoryResumeOffset > 0) {
      json.olderHistoryResumeOffset = this.olderHistoryResumeOffset;
    }
    if (this.olderHistoryCompletedGap != null) {
      json.olderHistoryCompletedGap = this.olderHistoryCompletedGap;
      json.olderHistoryWalkVersion = kOlderHistoryWalkVersion;
    }
    return json;
  }

  /** Применяет счётчик и возвращается после первой загрузки соответствующих заголовков. */
  async syncRecentArrivalsWithServerCounts(
    countTotal: number,
    countUnread: number,
    background = false,
  ): Promise<ArrayColl<OWAEMail>> {
    this.beginObserverMute();
    try {
      this.applyServerCounts(countTotal, countUnread);
      this.dirty = true;
      return await this.serverCountSyncRunOnce.runOnce(async () => {
        let messages = await this.syncRecentArrivals(background);
        void this.serverCountSyncRetryRunOnce.runOnce(
          () => this.retryRecentArrivalsUntilCaughtUp(background),
        ).catch(ex => this.account.errorCallback(ex));
        return messages;
      });
    } finally {
      this.endObserverMute();
      if (!this._muteObservers) {
        this.notifyObservers();
      }
    }
  }

  /** Повторяет быструю синхронизацию после первой отложенной выдачи заголовка. */
  protected async retryRecentArrivalsUntilCaughtUp(background = false): Promise<void> {
    for (let delaySeconds of kServerCountSyncRetryDelaysSeconds) {
      if (!this.isBehindServer()) {
        return;
      }
      await sleep(delaySeconds);
      await this.syncRecentArrivals(background);
    }
  }

  async moveMessagesToArchiveMailbox(messages: Collection<EMail>): Promise<void> {
    assert(this.account.archiveMailboxRoot, "Archive mailbox is not available");
    assert(!this.isArchiveMailbox, "Message is already in the archive mailbox");
    let sourceMessages = [...messages.contents] as OWAEMail[];
    assert(sourceMessages.length > 0, "Need messages");
    assert(sourceMessages.every(message => message.folder === this), "All messages must be from the same folder");
    assert(sourceMessages.every(message => message.itemID), "Message has no server ID");

    let itemIDs = sourceMessages.map(message => message.itemID as string);
    for (let itemID of itemIDs) {
      this.deletions.add(itemID);
    }
    let serverMoved = false;
    try {
      let result = await this.account.callOWA(owaArchiveMessagesRequest(this.id, sourceMessages));
      let responseItems = result?.ResponseMessages?.Items
        ?? (result?.ResponseClass || result?.ResponseCode ? [result] : []);
      for (let responseItem of ensureArray(responseItems)) {
        if (responseItem.ResponseClass == "Error") {
          throw new OWAError({ json: responseItem });
        }
      }
      serverMoved = true;
      await this.removeMessagesAfterServerMove(messages);
    } finally {
      for (let itemID of itemIDs) {
        if (serverMoved) {
          this.releaseDeletionAfterGracePeriod(itemID);
        } else {
          this.deletions.delete(itemID);
        }
      }
    }
  }

  async fetchNewMailQuick(): Promise<Collection<OWAEMail>> {
    return this.syncRecentArrivals();
  }

  /** Удаляет выбранные письма пакетно, не меняя fallback для одиночных или несовместимых операций. */
  override async deleteMessages(
    messages: Collection<EMail>,
    strategy = this.account.deleteStrategy,
  ): Promise<void> {
    let sourceMessages = [...messages.contents] as OWAEMail[];
    if (!sourceMessages.length) {
      return;
    }
    if (!sourceMessages.every(message => message.folder === this && !!message.itemID)) {
      await super.deleteMessages(messages, strategy);
      return;
    }

    let hardDelete = strategy == DeleteStrategy.DeleteImmediately ||
      [SpecialFolder.Trash, SpecialFolder.Spam].includes(this.specialFolder);
    if (hardDelete) {
      await this.deleteMessagesInBatches(sourceMessages);
      return;
    }

    let trash = this.account.findSpecialFolder(SpecialFolder.Trash);
    if (!(trash instanceof OWAFolder) || trash === this) {
      await super.deleteMessages(messages, strategy);
      return;
    }
    let sameServer =
      (this.account.mainAccount ?? this.account) == (trash.account.mainAccount ?? trash.account) &&
      sourceMessages.every(message => message.folder.account == this.account);
    if (!sameServer) {
      await super.deleteMessages(messages, strategy);
      return;
    }
    await trash.moveMessagesHereForDelete(sourceMessages);
  }

  /** Перемещает выбранные письма в корзину одним или несколькими MoveItem. */
  protected async moveMessagesHereForDelete(messages: readonly OWAEMail[]): Promise<void> {
    let sourceFolder = messages[0]?.folder;
    assert(sourceFolder, "Need source folder");
    assert(messages.every(message => message.folder === sourceFolder), "All messages must be from the same folder");
    assert(messages.every(message => !!message.itemID), "Message has no server ID");

    let sourceOWAFolder = sourceFolder instanceof OWAFolder ? sourceFolder : null;
    let needItemIdFix: OWAEMail[] = [];
    for (let i = 0; i < messages.length; i += kMoveItemBatchSize) {
      let batch = messages.slice(i, i + kMoveItemBatchSize);
      let itemIDs = batch.map(message => message.itemID as string);
      for (let itemID of itemIDs) {
        sourceFolder.deletions.add(itemID);
      }
      let serverMoved = false;
      let localMutationChanged = false;
      // Письмо пропадает из списка сразу, не дожидаясь ответа сервера
      // (на общем ящике он идёт секунды). При ошибке письмо возвращается.
      let hiddenOptimistically = batch.filter(message => sourceFolder.messages.contains(message));
      if (hiddenOptimistically.length) {
        sourceFolder.messages.removeAll(hiddenOptimistically);
      }
      try {
        let newItemIDs: Map<string, string>;
        try {
          newItemIDs = await this.moveOrCopyMessagesReturningIDs("move", new ArrayColl([...batch]));
        } catch (ex) {
          if (hiddenOptimistically.length) {
            sourceFolder.messages.addAll(hiddenOptimistically);
            sourceFolder.notifyObservers();
          }
          throw ex;
        }
        serverMoved = true;
        sourceOWAFolder?.beginObserverMute();
        this.beginObserverMute();
        try {
          localMutationChanged = true;
          sourceFolder.messages.removeAll(batch);
          let unreadCount = batch.filter(message => !message.isRead).length;
          let newArrivedCount = batch.filter(message => message.isNewArrived).length;
          sourceOWAFolder?.noteLocalDeleteMutation(batch.length, unreadCount);
          sourceFolder.countTotal = Math.max(0, sourceFolder.countTotal - batch.length);
          sourceFolder.countUnread = Math.max(0, sourceFolder.countUnread - unreadCount);
          sourceFolder.countNewArrived = Math.max(0, sourceFolder.countNewArrived - newArrivedCount);
          this.countUnread += unreadCount;
          this.countTotal += batch.length;
          this.countNewArrived += newArrivedCount;

          for (let message of batch) {
            let oldItemID = message.itemID as string;
            let newItemID = newItemIDs.get(oldItemID);
            message.isDeleted = false;
            message.folder = this;
            if (newItemID) {
              message.itemID = newItemID;
            } else {
              needItemIdFix.push(message);
            }
            this.markPreservedMoved(message);
            if (message.downloadComplete && !message.dbID && !message.rawText && !message.rawHTMLDangerous) {
              message.downloadComplete = false;
            }
          }
          try {
            for (let message of batch) {
              await message.saveMetadataLocally();
            }
          } catch (ex) {
            // The server move already succeeded. Keep the moved headers visible
            // even if one local metadata write fails; the next sync repairs it.
            this.addMessagesIfAbsent(batch);
            throw ex;
          }
          this.addMessagesIfAbsent(batch);
          // Сохраняем оба счётчика после каждой успешной MoveItem-порции.
          // Иначе после перезапуска кеш снова показывает старый unread-бейдж,
          // хотя письма уже удалены из исходной папки локально.
          if (sourceOWAFolder?.dbID) {
            await sourceOWAFolder.storage.saveFolderProperties(sourceOWAFolder);
          }
          if (this.dbID) {
            await this.storage.saveFolderProperties(this);
          }
        } finally {
          this.endObserverMute();
          sourceOWAFolder?.endObserverMute();
        }
      } finally {
        if (localMutationChanged) {
          sourceFolder.notifyObservers();
          this.notifyObservers();
        }
        for (let itemID of itemIDs) {
          if (serverMoved && sourceFolder instanceof OWAFolder) {
            sourceFolder.releaseDeletionAfterGracePeriod(itemID);
          } else {
            sourceFolder.deletions.delete(itemID);
          }
        }
      }
    }
    if (needItemIdFix.length) {
      this.fixMovedItemIdsInBackground(needItemIdFix);
    }
  }

  /** Удаляет выбранные письма пакетными DeleteItem-запросами Exchange. */
  protected async deleteMessagesInBatches(messages: readonly OWAEMail[]): Promise<void> {
    let itemIDs = [...new Set(messages
      .map(message => message.itemID)
      .filter((itemID): itemID is string => !!itemID))];
    let messagesByItemID = new Map<string, OWAEMail[]>();
    for (let message of messages) {
      if (message.itemID) {
        let items = messagesByItemID.get(message.itemID) ?? [];
        items.push(message);
        messagesByItemID.set(message.itemID, items);
      }
    }
    for (let itemID of itemIDs) {
      this.deletions.add(itemID);
    }
    let serverDeleted = new Set<string>();
    let removedMessages = new Set<OWAEMail>();
    let removeLocally = async (message: OWAEMail): Promise<void> => {
      if (removedMessages.has(message)) {
        return;
      }
      removedMessages.add(message);
      let wasUnread = !message.isRead;
      let wasNew = message.isNewArrived;
      await message.deleteMessageLocally();
      this.countTotal = Math.max(0, this.countTotal - 1);
      if (wasUnread) {
        this.countUnread = Math.max(0, this.countUnread - 1);
      }
      if (wasNew) {
        this.countNewArrived = Math.max(0, this.countNewArrived - 1);
      }
    };
    let mailbox = this.account.isDependentAccount ? this.account.username : undefined;
    // Письма пропадают из списка сразу, не дожидаясь ответа сервера
    // (на общем ящике он идёт секунды). Не удалённые на сервере возвращаются.
    let hiddenOptimistically = messages.filter(message => this.messages.contains(message));
    if (hiddenOptimistically.length) {
      this.messages.removeAll(hiddenOptimistically);
    }
    try {
      for (let i = 0; i < itemIDs.length; i += kDeleteItemBatchSize) {
        let batchIDs = itemIDs.slice(i, i + kDeleteItemBatchSize);
        let result = await this.account.callOWA(new OWADeleteItemRequest(batchIDs, {
          DeleteType: "HardDelete",
          SendMeetingCancellations: "SendToNone",
          SuppressReadReceipts: true,
        }), mailbox);
        let responseItems = result?.ResponseMessages?.Items
          ?? (result?.ResponseClass || result?.ResponseCode ? [result] : null);
        let responses = responseItems ? ensureArray(responseItems) : [];
        if (responses.length == 1 && batchIDs.length > 1 &&
            responses[0]?.ResponseClass == "Success" && responses[0]?.ResponseCode == "NoError") {
          responses = batchIDs.map(() => responses[0]);
        }
        if (responses.length != batchIDs.length) {
          throw new OWAError({ message: "Exchange returned an incomplete DeleteItem response" });
        }
        let failedResponse: any = null;
        let messagesToRemove: OWAEMail[] = [];
        for (let index = 0; index < batchIDs.length; index++) {
          let response = responses[index];
          if (isDeleteItemFailure(response, this.mayHaveStaleItemID(messagesByItemID.get(batchIDs[index])))) {
            failedResponse ??= response;
            continue;
          }
          let itemID = batchIDs[index];
          serverDeleted.add(itemID);
          this.releaseDeletionAfterGracePeriod(itemID);
          messagesToRemove.push(...(messagesByItemID.get(itemID) ?? []));
        }
        this.beginObserverMute();
        try {
          let messagesToRemoveOnce = messagesToRemove.filter(message => !removedMessages.has(message));
          this.noteLocalDeleteMutation(
            messagesToRemoveOnce.length,
            messagesToRemoveOnce.filter(message => !message.isRead).length,
          );
          this.messages.removeAll(messagesToRemove);
          await Promise.all(messagesToRemove.map(removeLocally));
        } finally {
          this.endObserverMute();
          if (batchIDs.some(itemID => serverDeleted.has(itemID))) {
            this.notifyObservers();
          }
        }
        if (messagesToRemove.length && this.dbID) {
          await this.storage.saveFolderProperties(this);
        }
        if (failedResponse) {
          throw new OWAError({ json: failedResponse });
        }
      }
    } finally {
      for (let itemID of itemIDs) {
        if (!serverDeleted.has(itemID)) {
          this.deletions.delete(itemID);
        }
      }
      let toRestore = hiddenOptimistically.filter(message =>
        !message.isDeleted && !(message.itemID && serverDeleted.has(message.itemID)));
      if (toRestore.length) {
        this.addMessagesIfAbsent(toRestore);
        this.notifyObservers();
      }
    }
  }

  /** Очищает обычную папку одним MoveItem, а не отдельным запросом на письмо. */
  override async clearFolder(): Promise<void> {
    if (this.specialFolder == SpecialFolder.Trash || this.specialFolder == SpecialFolder.Spam) {
      await this.deleteAllMessages();
      return;
    }
    this.clearProgress = {
      phase: "preparing",
      completed: 0,
      total: Math.max(this.countTotal, this.messages.length),
    };
    let messages: OWAEMail[];
    try {
      await this.readFolder();
      let trashFolder = this.account.findSpecialFolder(SpecialFolder.Trash);
      // «Удалённые» сервера совпадают с корзиной программы только в своём
      // ящике: у общего ящика и сетевого архива — прежний перенос в корзину
      if (trashFolder instanceof OWAFolder && trashFolder.account == this.account &&
          !this.account.isDependentAccount && !this.isArchiveMailbox && !trashFolder.isArchiveMailbox &&
          await this.emptyFolderToTrash(trashFolder)) {
        return;
      }
      if (this.dirty) {
        await this.refreshCountsFromServer();
      }
      if (this.countTotal != this.messages.length) {
        await this.listMessages(false, true);
      }
      if (this.countTotal > this.messages.length) {
        // Exchange отдал не все элементы: перенос части создал бы видимость очистки
        throw new Error(gt`The folder could not be cleared completely. Please try again later.`);
      }
      messages = [...this.messages.contents];
      if (!messages.length) {
        return;
      }
      this.clearProgress = {
        phase: "deleting",
        completed: 0,
        total: messages.length,
      };
      let trash = this.account.findSpecialFolder(SpecialFolder.Trash);
      assert(trash, gt`Trash folder is not set. Please go to folder properties and set Use As: Trash.`);
      if (trash instanceof OWAFolder) {
        await trash.moveMessagesHereForClear(new ArrayColl(messages));
      } else {
        await trash.moveMessagesHere(new ArrayColl(messages));
      }
      this.clearProgress = {
        phase: "deleting",
        completed: messages.length,
        total: messages.length,
      };
    } finally {
      this.clearProgress = null;
    }
  }

  /**
   * «Очистить папку» как в Outlook: EmptyFolder с MoveToDeletedItems переносит
   * в «Удалённые» всё содержимое папки одним запросом — без загрузки списка
   * писем и без MoveItem на тысячи ItemIds, на котором очистка большой папки
   * «висела» без видимого хода. Папка пустеет сразу; при ошибке письма вернутся.
   * @returns false, если сервер не выполнил EmptyFolder: тогда очищаем пачками
   */
  protected async emptyFolderToTrash(trash: OWAFolder): Promise<boolean> {
    let messages = [...this.messages.contents];
    let itemIDs = [...new Set(messages
      .map(message => message.itemID)
      .filter((itemID): itemID is string => !!itemID))];
    let total = Math.max(this.countTotal, messages.length);
    let unread = Math.max(this.countUnread, messages.filter(message => !message.isRead).length);
    let previousCounts = {
      total: this.countTotal,
      unread: this.countUnread,
      newArrived: this.countNewArrived,
      dirty: this.dirty,
    };
    this.clearProgress = { phase: "deleting", completed: 0, total };
    for (let itemID of itemIDs) {
      this.deletions.add(itemID);
    }
    // Иначе устаревший GetFolder вернул бы очищенной папке прежние счётчики
    this.noteLocalDeleteMutation(total, unread);
    this.messages.removeAll(messages);
    this.countTotal = 0;
    this.countUnread = 0;
    this.countNewArrived = 0;
    try {
      await this.account.callOWA(owaEmptyFolderRequest(this.id, false, "MoveToDeletedItems"));
    } catch (ex) {
      for (let itemID of itemIDs) {
        this.deletions.delete(itemID);
      }
      this.clearLocalDeleteMutation();
      this.addMessagesIfAbsent(messages);
      this.countTotal = previousCounts.total;
      this.countUnread = previousCounts.unread;
      this.countNewArrived = previousCounts.newArrived;
      this.dirty = previousCounts.dirty;
      this.notifyObservers();
      // Не каждый OWA выполняет EmptyFolder для обычной папки. Настоящая
      // ошибка (например, нет прав) повторится в пакетном переносе.
      if (ex instanceof OWAError && !ex.isSessionLimit) {
        return false;
      }
      throw ex;
    }
    for (let itemID of itemIDs) {
      this.releaseDeletionAfterGracePeriod(itemID);
    }
    this.clearProgress = { phase: "deleting", completed: total, total };
    await this.deleteMessagesLocally(messages);
    // По фактическому списку: письма, пришедшие после очистки, остаются
    this.countTotal = this.messages.length;
    this.countUnread = this.localUnreadCount();
    this.countNewArrived = 0;
    this.countTotalDecreased = false;
    this.dirty = false;
    if (this.dbID) {
      await this.storage.saveFolderProperties(this);
    }
    // Перенесённое корзина подтянет с сервера при следующей синхронизации
    trash.countTotal += total;
    trash.countUnread += unread;
    trash.dirty = true;
    return true;
  }

  /** Uses Folder's optimistic local bookkeeping with OWA MoveItem in batches,
   * so a large folder shows progress instead of one huge request. */
  protected async moveMessagesHereForClear(messages: Collection<OWAEMail>): Promise<void> {
    if (!messages.hasItems) {
      return;
    }
    let sourceAccount = messages.first.folder.account;
    let sameServer = (sourceAccount.mainAccount ?? sourceAccount) == (this.account.mainAccount ?? this.account) &&
      messages.contents.every(message => message.folder.account == sourceAccount);
    if (!sameServer) {
      await this.moveMessagesHere(messages);
      return;
    }
    let source = messages.first.folder;
    if (source instanceof OWAFolder) {
      // Иначе первый устаревший GetFolder возвращал очищенной папке прежние
      // непрочитанные, и они показывались как «новые»
      source.noteLocalDeleteMutation(messages.length, messages.contents.filter(message => !message.isRead).length);
    }
    let all = messages.contents;
    for (let i = 0; i < all.length; i += kClearMoveBatchSize) {
      let batch = all.slice(i, i + kClearMoveBatchSize);
      await super.moveOrCopyMessagesHere("move", new ArrayColl(batch), true);
      if (source.clearProgress) {
        source.clearProgress = {
          phase: "deleting",
          completed: Math.min(i + batch.length, source.clearProgress.total),
          total: source.clearProgress.total,
        };
      }
    }
  }

  /** Удаляет корзину/спам пакетными DeleteItem-запросами Exchange. */
  override async deleteAllMessages(): Promise<void> {
    if (this.specialFolder != SpecialFolder.Trash && this.specialFolder != SpecialFolder.Spam) {
      await super.deleteAllMessages();
      return;
    }
    this.clearProgress = {
      phase: "preparing",
      completed: 0,
      total: Math.max(this.countTotal, this.messages.length),
    };
    let messages: OWAEMail[];
    try {
      await this.readFolder();
      if (this.dirty) {
        await this.refreshCountsFromServer();
      }
      // Очистка должна получить все заголовки, а не только локально открытые.
      // force=true не даёт listMessages() перейти в быстрый режим первой страницы
      // из-за рассинхрона локального кеша и серверного счётчика.
      if (this.countTotal != this.messages.length) {
        await this.listMessages(false, true);
      }
      // TotalCount Exchange учитывает встречи, контакты, задачи и заметки,
      // которых нет в списке писем, а подпапки корзины в него не входят вовсе.
      // Такую папку очищает сам сервер, как «Очистить папку» в Outlook.
      if (this.countTotal > this.messages.length || this.emptyDeletesSubFolders) {
        await this.emptyFolderOnServer();
        return;
      }
      messages = [...this.messages.contents];
    } catch (ex) {
      this.clearProgress = null;
      throw ex;
    }
    this.clearProgress = {
      phase: "deleting",
      completed: 0,
      total: messages.length,
    };
    let itemIDs = [...new Set(messages
      .map(message => message.itemID)
      .filter((itemID): itemID is string => !!itemID))];
    let messagesByItemID = new Map<string, OWAEMail[]>();
    for (let message of messages) {
      if (message.itemID) {
        let items = messagesByItemID.get(message.itemID) ?? [];
        items.push(message);
        messagesByItemID.set(message.itemID, items);
      }
    }
    for (let itemID of itemIDs) {
      this.deletions.add(itemID);
    }
    let serverDeleted = new Set<string>();
    let removedMessages = new Set<OWAEMail>();
    let removeLocally = async (message: OWAEMail): Promise<void> => {
      if (removedMessages.has(message)) {
        return;
      }
      removedMessages.add(message);
      let wasUnread = !message.isRead;
      let wasNew = message.isNewArrived;
      await message.deleteMessageLocally();
      this.countTotal = Math.max(0, this.countTotal - 1);
      if (wasUnread) {
        this.countUnread = Math.max(0, this.countUnread - 1);
      }
      if (wasNew) {
        this.countNewArrived = Math.max(0, this.countNewArrived - 1);
      }
    };
    let completed = false;
    // Общий ящик: как и при удалении выбранных писем, запрос идёт в контексте этого ящика
    let mailbox = this.account.isDependentAccount ? this.account.username : undefined;
    try {
      for (let i = 0; i < itemIDs.length; i += kDeleteItemBatchSize) {
        let batchIDs = itemIDs.slice(i, i + kDeleteItemBatchSize);
        let responses = await this.hardDeleteItemsOnServer(batchIDs, mailbox);
        let failedResponse: any = null;
        for (let index = 0; index < batchIDs.length; index++) {
          let response = responses[index];
          if (isDeleteItemFailure(response, this.mayHaveStaleItemID(messagesByItemID.get(batchIDs[index])))) {
            failedResponse ??= response;
            continue;
          }
          let itemID = batchIDs[index];
          serverDeleted.add(itemID);
          this.releaseDeletionAfterGracePeriod(itemID);
          for (let message of messagesByItemID.get(itemID) ?? []) {
            if (!removedMessages.has(message)) {
              this.noteLocalDeleteMutation(1, message.isRead ? 0 : 1);
            }
            await removeLocally(message);
          }
        }
        this.clearProgress = {
          phase: "deleting",
          completed: removedMessages.size,
          total: messages.length,
        };
        if (failedResponse) {
          throw new OWAError({ json: failedResponse });
        }
      }
      // Заголовок без ItemId нельзя отправить в Exchange, но его безопасно
      // удалить из локального кеша после успешного удаления на сервере.
      for (let message of messages) {
        if (!message.itemID) {
          await removeLocally(message);
        }
      }
      // По фактическому списку, а не нулём: письма, попавшие в корзину во время
      // очистки, остаются и должны быть видны в счётчике
      this.countTotal = this.messages.length;
      this.countUnread = this.localUnreadCount();
      this.countNewArrived = 0;
      this.countTotalDecreased = false;
      this.dirty = false;
      completed = true;
      if (this.dbID) {
        await this.storage.saveFolderProperties(this);
      }
    } finally {
      for (let itemID of itemIDs) {
        if (!serverDeleted.has(itemID)) {
          this.deletions.delete(itemID);
        }
      }
      if (!completed && serverDeleted.size) {
        this.countTotalDecreased = true;
        this.dirty = true;
      }
      this.clearProgress = null;
    }
  }

  /** Окончательно удаляет элементы пакетом DeleteItem.
   * @returns ответ сервера по каждому ItemId, в порядке `itemIDs` */
  protected async hardDeleteItemsOnServer(itemIDs: string[], mailbox: string | undefined): Promise<any[]> {
    let result = await this.account.callOWA(new OWADeleteItemRequest(itemIDs, {
      DeleteType: "HardDelete",
      // Exchange требует этот параметр для элементов календаря. Очистка
      // почтовой папки не должна отправлять участникам отмену встречи.
      SendMeetingCancellations: "SendToNone",
      SuppressReadReceipts: true,
    }), mailbox);
    let responseItems = result?.ResponseMessages?.Items
      ?? (result?.ResponseClass || result?.ResponseCode ? [result] : null);
    let responses = responseItems ? ensureArray(responseItems) : [];
    if (responses.length == 1 && itemIDs.length > 1 &&
        responses[0]?.ResponseClass == "Success" && responses[0]?.ResponseCode == "NoError") {
      // Некоторые серверы отвечают одним Success на весь пакет
      responses = itemIDs.map(() => responses[0]);
    }
    if (responses.length != itemIDs.length) {
      throw new OWAError({ message: "Exchange returned an incomplete DeleteItem response" });
    }
    return responses;
  }

  /** Очистка корзины удаляет и её подпапки, как «Очистить папку» в Outlook.
   * У спама подпапки пользователя не трогаем. */
  protected get emptyDeletesSubFolders(): boolean {
    return this.specialFolder == SpecialFolder.Trash && this.subFolders.hasItems;
  }

  /**
   * Очищает корзину или спам на сервере целиком: письма, встречи, контакты,
   * задачи, заметки и (в корзине) подпапки. Сначала одной операцией
   * EmptyFolder, а если сервер её не выполнил — пачками до конца.
   * Локальный список очищается, только когда сервер подтвердил очистку.
   */
  protected async emptyFolderOnServer(): Promise<void> {
    // Общий ящик: запрос идёт в контексте этого ящика, как и DeleteItem
    let mailbox = this.account.isDependentAccount ? this.account.username : undefined;
    let deleteSubFolders = this.emptyDeletesSubFolders;
    let messages = [...this.messages.contents];
    let itemIDs = [...new Set(messages
      .map(message => message.itemID)
      .filter((itemID): itemID is string => !!itemID))];
    let total = Math.max(this.countTotal, messages.length);
    this.clearProgress = { phase: "deleting", completed: 0, total };
    for (let itemID of itemIDs) {
      this.deletions.add(itemID);
    }
    let emptied = false;
    try {
      try {
        await this.account.callOWA(owaEmptyFolderRequest(this.id, deleteSubFolders), mailbox);
      } catch (ex) {
        if (!(ex instanceof OWAError) || ex.isSessionLimit) {
          throw ex;
        }
        // Не каждый OWA выполняет EmptyFolder. Настоящая ошибка (например,
        // нет прав) повторится и в пакетном удалении и дойдёт до пользователя.
        await this.emptyFolderInBatches(mailbox, deleteSubFolders, total);
      }
      emptied = true;
      for (let itemID of itemIDs) {
        this.releaseDeletionAfterGracePeriod(itemID);
      }
      // Иначе устаревший GetFolder вернул бы очищенной папке прежние счётчики
      this.noteLocalDeleteMutation(this.countTotal, this.countUnread);
      await this.deleteMessagesLocally(messages.filter(message => this.messages.contains(message)));
      if (deleteSubFolders) {
        for (let subFolder of [...this.subFolders.contents]) {
          await subFolder.deleteItLocally();
        }
      }
      // По фактическому списку: письма, пришедшие после очистки, остаются
      this.countTotal = this.messages.length;
      this.countUnread = this.localUnreadCount();
      this.countNewArrived = 0;
      this.countTotalDecreased = false;
      this.dirty = false;
      this.clearProgress = { phase: "deleting", completed: total, total };
      if (this.dbID) {
        await this.storage.saveFolderProperties(this);
      }
    } finally {
      if (!emptied) {
        for (let itemID of itemIDs) {
          this.deletions.delete(itemID);
        }
        // Часть элементов могла уже исчезнуть: следующая синхронизация сверит список
        this.dirty = true;
      }
      this.clearProgress = null;
    }
  }

  /** Запасной путь очистки без EmptyFolder. FindItem возвращает элементы любых
   * типов, поэтому удаляем первую страницу, пока папка не опустеет. */
  protected async emptyFolderInBatches(mailbox: string | undefined, deleteSubFolders: boolean, total: number): Promise<void> {
    let completed = 0;
    let previousPage = "";
    let emptied = false;
    for (let pass = 0; pass < this.maxFindItemPages() && !emptied; pass++) {
      let result = await this.account.callOWA(owaFindMsgsInFolderRequest(this.id, kDeleteItemBatchSize), mailbox);
      let itemIDs = [...new Set(ensureArray(result?.RootFolder?.Items)
        .map(item => sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, ""))
        .filter(Boolean))];
      if (!itemIDs.length) {
        emptied = true;
        break;
      }
      let page = itemIDs.join("\u0000");
      if (page == previousPage) {
        // Сервер подтвердил удаление, но снова отдаёт те же элементы
        break;
      }
      previousPage = page;
      let responses: any[];
      try {
        responses = await this.hardDeleteItemsOnServer(itemIDs, mailbox);
      } catch (ex) {
        // Ответ на единственный элемент с ошибкой callOWA бросает сам.
        // «Не найдено» значит, что элемента уже нет; если он всё же остался,
        // следующая страница FindItem повторится и очистка остановится.
        if (!(itemIDs.length == 1 && ex instanceof OWAError && ex.type == "ErrorItemNotFound")) {
          throw ex;
        }
        responses = [{ ResponseClass: "Success", ResponseCode: "NoError" }];
      }
      let failedResponse = responses.find(response => isDeleteItemFailure(response));
      if (failedResponse) {
        throw new OWAError({ json: failedResponse });
      }
      completed += itemIDs.length;
      this.clearProgress = { phase: "deleting", completed: Math.min(completed, total), total };
    }
    if (!emptied) {
      throw new Error(gt`The folder could not be cleared completely. Please try again later.`);
    }
    if (deleteSubFolders) {
      for (let subFolder of this.subFolders.contents) {
        await (subFolder as OWAFolder).deleteItOnServer();
      }
    }
  }

  /** Для OWA нужна полноценная сверка через FindItem: базовая реализация может
   * ограничиться первой страницей, если кешированный счётчик уже обновился. */
  override async fullResync(): Promise<void> {
    return trackMailSync(() => this.fullResyncUntracked());
  }

  private async fullResyncUntracked(): Promise<void> {
    this.syncState = null;
    this.dirty = true;
    await this.listMessages(false, true);
    await this.storage.saveFolder(this);
  }

  /** User opened the folder — load headers when the cache is empty or badges moved. */
  async syncOnFolderOpen(cacheFirstForSharedMailbox = false): Promise<Collection<OWAEMail>> {
    await this.readFolder();
    this.dedupeMessagesByItemID();
    let readStateReconcile = this.reconcileCachedUnreadReadStates(true);
    if (cacheFirstForSharedMailbox && this.account.isDependentAccount && this.messages.hasItems) {
      void readStateReconcile.catch(ex => this.account.handleBackgroundSyncError(ex));
    } else {
      await readStateReconcile;
    }
    if (cacheFirstForSharedMailbox && this.account.isDependentAccount && this.messages.hasItems) {
      this.completeInitialSync();
      this.refreshVisibleMessageMetadataInBackground();
      this.backfillMessageActionFlags();
      void this.refreshOpenFolder(true).catch(ex => {
        if (!(ex instanceof OWAError && ex.isSessionLimit)) {
          this.account.handleBackgroundSyncError(ex);
        }
      });
      return this.messages;
    }
    let needsFetch = (this.messages.isEmpty && (this.countTotal > 0 || this.countUnread > 0))
      || this.dirty
      || this.countNewArrived > 0
      || this.unreadBehindServer()
      || this.isBehindServer();
    if (!needsFetch) {
      this.completeInitialSync();
      if (this.account.isDependentAccount) {
        // Кешированный нулевой счётчик не доказывает отсутствие новых писем
        // в shared-папке. Проверяем сервер при открытии, не дожидаясь poller.
        try {
          await this.refreshOpenFolder();
        } catch (ex) {
          if (!(ex instanceof OWAError && ex.isSessionLimit)) {
            this.account.handleBackgroundSyncError(ex);
          }
        }
      }
      if (this.recentMessagesNeedCategoryRefresh()) {
        let messages = await this.syncRecentArrivals();
        this.refreshVisibleMessageMetadataInBackground();
        return messages;
      }
      this.refreshVisibleMessageMetadataInBackground();
      this.backfillMessageActionFlags();
      return this.messages;
    }
    let msgs = await this.getNewMessages(true);
    await this.reconcileCachedUnreadReadStates(true);
    if (this.unreadBehindServer()) {
      msgs.addAll(await this.syncUnreadMessagesIfNeeded());
    }
    if (!msgs.hasItems && (this.isBehindServer() || this.unreadBehindServer())) {
      // Быстрая страница может вернуть пусто на shared/on-premise OWA, хотя
      // бейдж уже обновился. Повторяем обычную страницу при открытии, а полную
      // сверку делаем ограниченной порцией, только если счётчики расходятся.
      msgs = await this.listMessages(true, true);
      if (!msgs.hasItems && (this.isBehindServer() || this.unreadBehindServer())) {
        msgs = await this.listMessages(false, true, kMaxFetchCount * 2);
      }
      await this.finishNewMessages(msgs, true);
    }
    if (!this.isBehindServer()) {
      this.dirty = false;
    }
    this.completeInitialSync();
    this.refreshVisibleMessageMetadataInBackground();
    this.backfillMessageActionFlags();
    this.notifyObservers();
    return msgs;
  }

  /** Возвращает ItemId локальных строк, которые всё ещё выглядят непрочитанными. */
  protected cachedUnreadItemIDs(): string[] {
    let ids = new Set<string>();
    for (let message of this.messages) {
      let id = message.itemID;
      if (id && !message.isRead && !this.deletions.has(id)) {
        ids.add(id);
      }
    }
    return [...ids];
  }

  /**
   * Сверяет локальные unread-строки с авторитетным IsRead из GetItem.
   * GetFolder сообщает только число и не содержит ItemId, поэтому после
   * загрузки старого кеша невозможно определить, какие именно строки были
   * прочитаны в Outlook. Проверяем все локальные unread, но только когда
   * серверный снимок уже ниже локального бейджа.
   */
  protected async reconcileCachedUnreadReadStates(force = false): Promise<void> {
    if (!this.haveReadFolder || this.lastServerCountUnread == null) {
      return;
    }
    if (this.cachedReadStateReconcilePromise) {
      return this.cachedReadStateReconcilePromise;
    }
    let unreadIDs = this.cachedUnreadItemIDs();
    if (!unreadIDs.length || unreadIDs.length <= this.countUnread) {
      return;
    }
    let now = Date.now();
    if (!force && now - this.lastCachedReadStateReconcileAt < kCachedReadStateReconcileRetryMs) {
      return;
    }
    this.lastCachedReadStateReconcileAt = now;
    let reconcile = (async () => {
      let lock = await this.listMessagesLock.lock();
      try {
        let currentUnreadIDs = this.cachedUnreadItemIDs();
        if (!currentUnreadIDs.length || currentUnreadIDs.length <= this.countUnread) {
          return;
        }
        for (let i = 0; i < currentUnreadIDs.length; i += kMaxFetchCount) {
          await this.refreshMessages(currentUnreadIDs.slice(i, i + kMaxFetchCount), true);
        }
        if (this.dbID) {
          await this.storage.saveFolderProperties(this);
        }
      } finally {
        lock.release();
      }
    })();
    this.cachedReadStateReconcilePromise = reconcile;
    try {
      await reconcile;
    } finally {
      if (this.cachedReadStateReconcilePromise === reconcile) {
        this.cachedReadStateReconcilePromise = null;
      }
    }
  }

  /**
   * GetItem для видимой страницы — единственный надёжный способ подтянуть
   * категории после правки в Outlook (FindItem на shared часто пустой).
   */
  async refreshVisibleMessageMetadata(limit = kRecentCategoryRefreshCount): Promise<void> {
    if (this.visibleMetadataRefreshPromise) {
      return this.visibleMetadataRefreshPromise;
    }
    let refresh = (async () => {
      let ids = this.messages.contents
        .slice(0, limit)
        .map(message => message.pID == null ? "" : String(message.pID))
        .filter(Boolean);
      if (!ids.length) {
        return;
      }
      let lock = await this.listMessagesLock.lock();
      try {
        await this.refreshMessages(ids);
      } finally {
        lock.release();
      }
    })();
    this.visibleMetadataRefreshPromise = refresh;
    try {
      await refresh;
    } finally {
      if (this.visibleMetadataRefreshPromise === refresh) {
        this.visibleMetadataRefreshPromise = null;
      }
    }
  }

  protected refreshVisibleMessageMetadataInBackground(): void {
    void this.refreshVisibleMessageMetadata().catch(ex => this.account.errorCallback(ex));
  }

  /** Интервал фонового GetItem для открытой папки (shared чаще — слабее push). */
  visibleMetadataRefreshIntervalMs(): number {
    return this.account.isDependentAccount || this.account.hasSharedFolderRoot
      ? kVisibleMetadataRefreshSharedMs
      : kVisibleMetadataRefreshMs;
  }

  protected async finishNewMessages(newMsgs: Collection<OWAEMail>, recentOnly: boolean): Promise<Collection<OWAEMail>> {
    if (recentOnly || this.account.isDependentAccount || this.account.hasSharedFolderRoot) {
      void this.downloadMessages(newMsgs).catch(this.account.errorCallback);
    } else {
      await this.downloadMessages(newMsgs);
    }
    if (!this.attachmentFlagsSynced && this.messages.hasItems) {
      void this.syncHasAttachmentFlags().catch(ex => this.account.errorCallback(ex));
    }
    return newMsgs;
  }

  /**
   * OWA sync uses SyncFolderItems when available; otherwise falls back to
   * count-driven FindItem paging (see listMessages).
   */
  async folderCountsChanged(forceServerRefresh = false) {
    if (this.dirty && !forceServerRefresh) {
      this.dirty = false;
      return true;
    }
    let result = await this.account.callOWA(
      owaFolderCountsRequest(this.id),
      this.account.isDependentAccount ? this.account.username : undefined,
    );
    let folder = result?.Folders?.[0];
    if (!folder) {
      return false;
    }
    let countTotal = sanitize.integer(folder.TotalCount, this.countTotal);
    let countUnread = sanitize.integer(folder.UnreadCount, this.countUnread);
    let previousServerTotal = this.lastServerCountTotal;
    let previousServerUnread = this.lastServerCountUnread;
    if (this.countTotal == countTotal && this.countUnread == countUnread) {
      // Равный счётчик не доказывает, что локальный список уже сверён.
      // Признак уменьшения должен жить до завершения полного FindItem:
      // иначе следующий быстрый опрос сбросит его, оставив старые строки.
      return false;
    }
    let previousTotal = this.countTotal;
    let previousUnread = this.countUnread;
    if (countTotal < this.countTotal) {
      this.countTotalDecreased = true;
    }
    this.applyServerCounts(countTotal, countUnread);
    // Сравниваем применённые и сырые счётчики отдельно. Устаревший
    // UnreadCount, который уже подавлен после локального чтения, не должен
    // считаться новым изменением при каждом опросе папки.
    return previousTotal != this.countTotal || previousUnread != this.countUnread ||
      previousServerTotal != countTotal || previousServerUnread != countUnread;
  }

  /** Local message list is behind server folder counters.
   * Расхождение непрочитанных с частичным кешем здесь не триггер:
   * непрочитанные могут лежать за пределами загруженной страницы. */
  protected needsRecentRefresh(): boolean {
    if (this.dirty) {
      return true;
    }
    if (this.messages.isEmpty && this.countTotal > 0) {
      return true;
    }
    if (this.messages.length > this.countTotal) {
      return true;
    }
    return false;
  }

  /** Время последней попытки полного обхода папки (при создании папки — момент создания). */
  protected lastFullListAttemptAt = Date.now();

  /** Surplus local messages prove a server-side delete or move. */
  protected needsFullReconcile(): boolean {
    if (this.countTotalDecreased && this.messages.length <= this.countTotal) {
      this.countTotalDecreased = false;
    }
    return this.countTotalDecreased || this.messages.length > this.countTotal
      || this.periodicReconcileDue();
  }

  /** Удаление на сервере при неизменном TotalCount (одно удалено, одно пришло)
   * счётчики не выдают, а дельта могла его не получить — «призрак» жил бы вечно.
   * Поэтому раз в полчаса папка сверяется целиком, пока обход недорогой. */
  protected periodicReconcileDue(): boolean {
    return this.countTotal > 0
      && this.messages.length <= kPeriodicReconcileMaxMessages
      && Date.now() - this.lastFullListAttemptAt > kPeriodicReconcileMs;
  }

  /**
   * Reads the complete folder when counts changed, or only its first page for
   * the background poll so existing message properties stay current.
   * `force` is used to reconcile a count decrease after the quick poll.
   */
  async listMessages(
    recentOnly = false,
    force = false,
    maxItems?: number,
    stopBefore?: Date,
    startOffset?: number,
    maxPagesOverride?: number,
    queryString?: string,
    fromEndOverride?: boolean,
  ): Promise<Collection<OWAEMail>> {
    await this.readFolder();
    let lock = await this.listMessagesLock.lock();
    try {
      if (!recentOnly && !force) {
        let changed = await this.folderCountsChanged();
        if (!changed) {
          if (this.needsRecentRefresh()) {
            recentOnly = true;
          } else {
            return new ArrayColl<OWAEMail>();
          }
        }
      }

      if (recentOnly && Date.now() - this.lastCountRefreshAt > kRecentCountRefreshSkipMs) {
        // Вызывающий обычно уже применил свежие счётчики (badge-опрос,
        // refreshOpenFolder, syncFolderAfterServerCountUpdate). Но если нет —
        // проверяем сервер принудительно: dirty-короткое замыкание внутри
        // folderCountsChanged иначе «съело» бы проверку, и уменьшение
        // TotalCount осталось бы незамеченным.
        try {
          await this.folderCountsChanged(true);
        } catch (ex) {
          if (!(ex instanceof OWAError && ex.isSessionLimit)) {
            this.account.errorCallback(ex);
          }
        }
      }

      let isNewMail = this.newMessagesAreArrivals();
      let allMsgs = new ArrayColl<OWAEMail>();
      let newMsgs = new ArrayColl<OWAEMail>();
      let result: any = { RootFolder: { IncludesLastItemInRange: false } };
      let firstPage = true;
      let reachedLimit = false;
      let serverTotal: number | null = null;
      let headerFetchIncomplete = false;
      let pagesRead = 0;
      let paginationComplete = false;
      let validStopBefore = stopBefore && !Number.isNaN(stopBefore.getTime()) ? stopBefore : null;
      if (!recentOnly && !validStopBefore) {
        this.lastFullListAttemptAt = Date.now();
      }
      let validQueryString = validStopBefore && queryString?.trim() ? queryString.trim() : null;
      let request = validQueryString
        ? owaFindMsgsByQueryRequest(this.id, validQueryString, kMaxFetchCount)
        : owaFindMsgsInFolderRequest(
          this.id,
          kMaxFetchCount,
          recentOnly,
          recentOnly && (fromEndOverride ?? this.account.isDependentAccount),
        );
      let initialOffset = validStopBefore && startOffset != null
        ? Math.max(0, Math.trunc(startOffset))
        : 0;
      let recentDayCompleted = false;
      let seenPageSignatures = new Set<string>();
      let maxPages = validStopBefore
        ? Math.min(this.maxFindItemPages(), maxPagesOverride ?? kRecentDayFindItemPages)
        : this.maxFindItemPages();
      request.Body.Paging.Offset = initialOffset;
      while (pagesRead < maxPages) {
        pagesRead++;
        result = await this.callFolderSyncOWA(request);
        let resultTotal = Number(result?.RootFolder?.TotalItemsInView);
        if (Number.isFinite(resultTotal)) {
          serverTotal = Math.max(0, Math.trunc(resultTotal));
        }
        let messages = ensureArray(result?.RootFolder?.Items).slice();
        if (recentOnly && !validStopBefore && this.account.isDependentAccount && this.account.hasSharedFolderRoot &&
            this.account.username) {
          // Explicit Logon иногда возвращает непустую, но устаревшую
          // страницу. Пустой fallback её не обнаружит. Дополнительная
          // отсортированная delegate-страница покрывает и различие контекстов,
          // и серверы, у которых BasePoint=End не соответствует новым письмам.
          try {
            let alternate = await this.callFolderDelegateOWA(
              owaFindMsgsInFolderRequest(this.id, kMaxFetchCount, true),
            );
            let knownIDs = new Set(messages.map(message =>
              sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "")));
            for (let message of ensureArray(alternate?.RootFolder?.Items)) {
              let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
              if (id && !knownIDs.has(id)) {
                messages.push(message);
                knownIDs.add(id);
              }
            }
          } catch (ex) {
            if (!(ex instanceof OWAError && ex.isSessionLimit)) {
              this.account.handleBackgroundSyncError(ex);
            }
          }
        }
        if (!messages?.length && this.account.isDependentAccount && this.account.username &&
            (this.countTotal > 0 || this.countUnread > 0)) {
          // Первый запрос идёт через явный mailbox. Если Exchange всё равно
          // вернул пусто, пробуем delegate-контекст как совместимый fallback.
          try {
            result = await this.callFolderDelegateOWA(request);
            let explicitTotal = Number(result?.RootFolder?.TotalItemsInView);
            if (Number.isFinite(explicitTotal)) {
              serverTotal = Math.max(0, Math.trunc(explicitTotal));
            }
            messages = ensureArray(result?.RootFolder?.Items);
          } catch (ex) {
            if (!(ex instanceof OWAError && ex.isSessionLimit)) {
              this.account.errorCallback(ex);
            }
          }
        }
        if (!validStopBefore && this.account.isDependentAccount && this.account.username &&
            messages.some(item => !Object.prototype.hasOwnProperty.call(item, "IsRead"))) {
          // Без IsRead нельзя безопасно менять локальный unread-флаг:
          // новый заголовок по умолчанию считается непрочитанным.
          headerFetchIncomplete = true;
        }
        if (!messages?.length) {
          // Папка пуста или сервер не вернул следующую страницу.
          if (validStopBefore) {
            // Для сканирования текущего дня пустая страница не является
            // надёжной границей: Exchange может вернуть конец сортированной
            // выборки раньше страницы, которая подтверждает границу 00:00.
            // Повторяем тот же offset позже, а не молча фиксируем неполный список.
            if (validQueryString &&
                (initialOffset > 0 || request.Body.Paging.Offset > initialOffset)) {
              // AQS иногда отдаёт только часть результатов, а затем пустую
              // страницу. Такой ответ не доказывает границу 00:00: ниже
              // переключимся на обычный FindItem из папки.
              this.recentDaySyncQueryExhausted = true;
            }
            paginationComplete = false;
            headerFetchIncomplete = true;
          } else {
            paginationComplete = true;
          }
          break;
        }
        if (validStopBefore) {
          this.recentDaySyncSawMessages = true;
        }
        let hasOlderThanStop = validStopBefore && messages.some(message => {
          let received = dateFromOWAListItem(message);
          return received != null && received < validStopBefore;
        });
        if (validStopBefore && validQueryString && hasOlderThanStop) {
          // AQS `received:today` должен вернуть только текущий день. Старое
          // письмо означает, что сервер завершил/проигнорировал фильтр; не
          // принимаем такую страницу за границу дня и переходим к обычному
          // FindItem с контролируемой сортировкой.
          this.recentDaySyncQueryExhausted = true;
          paginationComplete = false;
          headerFetchIncomplete = true;
          break;
        }
        if (validStopBefore && messages.every(message => {
          let received = dateFromOWAListItem(message);
          return received != null && received < validStopBefore;
        })) {
          // FindItem отсортирован от новых писем к старым. После полной страницы
          // до границы текущего дня более старые страницы уже не содержат писем
          // за сегодня.
          recentDayCompleted = true;
          paginationComplete = true;
          break;
        }
        if (validStopBefore) {
          let hasCurrentDayMessage = messages.some(message => {
            let received = dateFromOWAListItem(message);
            return received != null && received >= validStopBefore;
          });
          if (hasCurrentDayMessage) {
            this.recentDaySyncSawCurrentDay = true;
            this.recentDaySyncSawAnyCurrentDay = true;
          }
        }
        let messagesToProcess = validStopBefore
          ? messages.filter(message => {
            let received = dateFromOWAListItem(message);
            return received == null || received >= validStopBefore;
          })
          : messages;
        let pageSignature = messages
          .map(message => sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, ""))
          .filter(Boolean)
          .join("\u0000");
        if (validStopBefore && pageSignature &&
            this.recentDaySyncLastPageSignature == pageSignature &&
            request.Body.Paging.Offset > initialOffset) {
          // Some Exchange builds return the same page for every later Offset.
          // Do not advance an artificial cursor forever: the caller switches
          // to the alternate paging context and retries from the beginning.
          this.recentDaySyncPageRepeated = true;
          headerFetchIncomplete = true;
          break;
        }
        if ((validStopBefore || !recentOnly) && pageSignature && seenPageSignatures.has(pageSignature)) {
          // Некоторые Exchange повторяют ту же страницу даже при новом
          // Offset. Не принимаем такой ответ за полную сверку и не держим
          // запрос открытым бесконечно.
          headerFetchIncomplete = true;
          if (validStopBefore) {
            this.recentDaySyncPageRepeated = true;
          }
          break;
        }
        if ((validStopBefore || !recentOnly) && pageSignature) {
          seenPageSignatures.add(pageSignature);
        }
        if (validStopBefore && pageSignature) {
          this.recentDaySyncLastPageSignature = pageSignature;
        }
        firstPage = false;
        let newMessageIDs: string[] = [];
        let changedEmails: OWAEMail[] = [];
        for (let message of messagesToProcess) {
          let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
          if (!id || this.deletions.has(id)) {
            continue;
          }
          let email = this.getEmailByItemID(id);
          if (email) {
            let wasUnread = !email.isRead;
            if (email.setFlags(message, "list")) {
              changedEmails.push(email);
              if (wasUnread && email.isRead) {
                this.countUnread = Math.max(0, this.countUnread - 1);
                this.countNewArrived = Math.max(0, this.countNewArrived - 1);
              } else if (!wasUnread && !email.isRead) {
                this.countUnread++;
              }
            }
            allMsgs.add(email);
          } else {
            newMessageIDs.push(id);
          }
        }
        await this.persistEmailFlagsAll(changedEmails);
        let newMsgsInIteration = await this.getNewMessageHeaders(newMessageIDs);
        let loadedHeaderIDs = new Set(newMsgsInIteration.contents
          .map(message => message.itemID)
          .filter((itemID): itemID is string => !!itemID));
        if (newMessageIDs.some(itemID =>
            !loadedHeaderIDs.has(itemID) && !this.getEmailByItemID(itemID))) {
          // FindItem уже доказал наличие ItemId, поэтому неполный GetItem не
          // может считаться полной сверкой. Иначе replaceAll удалит строки,
          // а счётчик продолжит сообщать о письмах, которых UI не показывает.
          headerFetchIncomplete = true;
        }
        for (let msg of newMsgsInIteration) {
          msg.isNewArrived = isNewMail;
        }
        newMsgs.addAll(newMsgsInIteration);

        if (recentOnly && !validStopBefore) {
          break;
        }

        if (maxItems != null && ((allMsgs.length + newMsgs.length) >= maxItems ||
            pagesRead >= Math.ceil(maxItems / kMaxFetchCount))) {
          reachedLimit = true;
          break;
        }

        let nextOffset = result.RootFolder?.IndexedPagingOffset;
        if (typeof nextOffset === "number" && nextOffset > request.Body.Paging.Offset) {
          let contiguousOffset = request.Body.Paging.Offset + messages.length;
          // For BasePoint=End, a few on-prem builds report an absolute
          // IndexedPagingOffset. In a current-day scan that jump would skip
          // hundreds of valid messages. A date-bound pass may safely advance
          // only by the page it actually received.
          request.Body.Paging.Offset = validStopBefore
            ? Math.min(nextOffset, contiguousOffset)
            : nextOffset;
        } else {
          request.Body.Paging.Offset += messages.length;
        }

        let includesLast = result?.RootFolder?.IncludesLastItemInRange;
        let totalCount = result?.RootFolder?.TotalItemsInView;
        // Для current-day scan единственный надёжный стоп-сигнал — строка
        // старше 00:00. IncludesLast/TotalItemsInView на этом Exchange могут
        // описывать только текущую сортированную выборку и преждевременно
        // обрывали догрузку на 231 письме вместо реальных 623.
        if (!validStopBefore) {
          if (includesLast === true) {
            paginationComplete = true;
            break;
          }
          if (typeof totalCount === "number" && request.Body.Paging.Offset >= totalCount) {
            paginationComplete = true;
            break;
          }
          if (messages.length < kMaxFetchCount && includesLast !== false) {
            paginationComplete = true;
            break;
          }
        }
      }

      if (validStopBefore) {
        this.recentDaySyncOffset = Math.max(initialOffset, request.Body.Paging.Offset);
        if (!recentDayCompleted) {
          // Ограниченный фоновый проход намеренно может быть неполным. Сохраняем
          // кеш аддитивно, а следующий проход продолжит со следующего offset.
          headerFetchIncomplete = true;
        }
      }

      if (validStopBefore && recentDayCompleted && !headerFetchIncomplete &&
          (this.recentDaySyncSawAnyCurrentDay || this.recentDaySyncAlternateAttempted)) {
        this.recentDaySyncCompletedKey = this.recentDayKey(validStopBefore);
      }

      if (!recentOnly && !reachedLimit && !paginationComplete) {
        // Защитный предел FindItem. Неполный результат сохраняется
        // аддитивно, без удаления существующих сообщений.
        headerFetchIncomplete = true;
      }

      if (!recentOnly && !reachedLimit) {
        let fetchedCount = allMsgs.length + newMsgs.length;
        let expectedCount = serverTotal ?? this.countTotal;
        if (expectedCount > fetchedCount) {
          // Нельзя заменять кеш первой неполной страницей: иначе серверный
          // счётчик останется большим, а UI покажет только часть папки.
          headerFetchIncomplete = true;
        }
      }

      if (recentOnly || reachedLimit) {
        if (newMsgs.hasItems) {
          this.addMessagesIfAbsent(newMsgs);
          this.refreshMessageContacts();
        }
        this.markCountsReconciled();
        if (headerFetchIncomplete) {
          this.dirty = true;
        }
        this.notifyObservers();
      } else if (firstPage && (this.countTotal > 0 ||
          // Непрочитанных не бывает больше, чем писем: если GetFolder подтвердил
          // 0 писем, ненулевой unread — устаревший локальный счётчик. Он не должен
          // удерживать в списке письма, которых на сервере уже нет.
          (this.countUnread > 0 && this.lastServerCountTotal !== 0))) {
        // The server gave us nothing for a folder it says is not empty. Taking
        // that at face value would delete the whole local copy of the folder.
        // Даже force не отменяет защиту: сначала должен прийти подтверждённый
        // GetFolder-счётчик 0, иначе временный пустой ответ Exchange является
        // рассинхроном, а не доказательством удаления.
        this.dirty = true;
        this.notifyObservers();
      } else if (headerFetchIncomplete) {
        // Сохраняем уже загруженные заголовки, но не удаляем старый кеш и не
        // сохраняем неполный результат как authoritative full reconcile.
        this.addMessagesIfAbsent(newMsgs);
        this.refreshMessageContacts();
        this.markCountsReconciled();
        this.dirty = true;
        this.notifyObservers();
      } else {
        // `subtract()` is a live collection observing both operands, so adding
        // to `allMsgs` while looping over it would skip the following entry
        // and leave that message behind in storage. Snapshot first.
        let stale = this.messages.contents.filter(email => !allMsgs.contains(email));
        let staleToDelete: EMail[] = [];
        for (let email of stale) {
          if (this.shouldPreserveMoved(email)) {
            allMsgs.add(email);
            continue;
          }
          staleToDelete.push(email);
        }
        if (staleToDelete.length > 1 && this.storage.deleteMessages) {
          await this.storage.deleteMessages(staleToDelete);
        } else {
          for (let email of staleToDelete) {
            await this.storage.deleteMessage(email);
          }
        }
        allMsgs.addAll(newMsgs);
        // Сверка читала страницы до того, как письмо удалили или перенесли
        // (очистка корзины во время синхронизации): не возвращаем его в список.
        // Иначе в корзине оставались тысячи «призраков» при счётчике 0.
        this.messages.replaceAll(allMsgs.contents.filter(email => !email.isDeleted && email.folder === this));
        this.refreshMessageContacts();
        // A forced/full FindItem is authoritative, including an empty result.
        // Persist the server total so a later restart cannot resurrect headers
        // that were deleted in Outlook while Jackdaw was not running.
        // FindItem (поисковый индекс) может отставать от GetFolder: полной
        // сверке нельзя позволять ПОДНИМАТЬ счётчик обратно — иначе осцилляция
        // 11274 ↔ 11275 и бесконечные пересверки.
        if (!recentOnly && !reachedLimit && serverTotal != null &&
            serverTotal < this.countTotal) {
          this.countTotal = serverTotal;
        }
        let reconciledUnread = this.localUnreadCount();
        let unreadChanged = false;
        if (this.countUnread != reconciledUnread) {
          if (reconciledUnread < this.countUnread) {
            this.countNewArrived = Math.max(0, this.countNewArrived - (this.countUnread - reconciledUnread));
          }
          this.countUnread = reconciledUnread;
          unreadChanged = true;
        }
        // Авторитетный полный проход: свежие строки с сервера — единственный
        // случай, когда локальные флаги могут уточнять бейдж.
        this.markCountsReconciled(true);
        if (newMsgs.hasItems || unreadChanged) {
          this.notifyObservers();
        }
        if (!recentOnly && !reachedLimit) {
          await this.storage.saveFolderProperties(this);
        }
      }
      this.completeInitialSync();
      this.backfillMessageActionFlags();
      return newMsgs;
    } finally {
      lock.release();
    }
  }

  /** Load attachment metadata for header-only messages (list icon + filters). */
  async syncHasAttachmentFlags(): Promise<void> {
    if (!this.id || this.attachmentFlagsSynced) {
      return;
    }
    if (Date.now() < this.nextAttachmentFlagsSyncAt && !this.attachmentFlagsSyncRunOnce.running) {
      return;
    }
    return this.attachmentFlagsSyncRunOnce.runOnce(() => this.scanHasAttachmentFlags());
  }

  protected async scanHasAttachmentFlags(): Promise<void> {
    if (this.attachmentFlagsSynced) {
      return;
    }
    this.nextAttachmentFlagsSyncAt = Date.now() + kAttachmentFlagsRetryMs;
    let request = owaFindMsgsInFolderRequest(
      this.id,
      kMaxFetchCount,
      false,
      this.account.isDependentAccount,
    );
    // Эта сверка обогащает только письма, уже находящиеся в локальном кеше.
    // Как только все известные ItemId встретились, сканировать остаток
    // многотысячной папки ради тех же флагов не требуется.
    let cachedByItemID = new Map(this.messages.contents
      .filter(message => !!message.itemID)
      .map(message => [message.itemID as string, message] as const));
    let pendingItemIDs = new Set(cachedByItemID.keys());
    let pagesRead = 0;
    let paginationComplete = pendingItemIDs.size == 0;
    let seenPageSignatures = new Set<string>();
    while (!paginationComplete && pagesRead < this.maxFindItemPages()) {
      pagesRead++;
      let result = await this.account.callOWA(request);
      let messages = ensureArray(result?.RootFolder?.Items);
      if (!messages.length) {
        paginationComplete = true;
        break;
      }
      let pageSignature = [...new Set(messages
        .map(message => sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, ""))
        .filter(Boolean))]
        .sort()
        .join("\u0000");
      if (pageSignature && seenPageSignatures.has(pageSignature)) {
        break;
      }
      if (pageSignature) {
        seenPageSignatures.add(pageSignature);
      }
      let changedEmails: EMail[] = [];
      for (let message of messages) {
        let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
        if (!id) {
          continue;
        }
        let email = cachedByItemID.get(id);
        if (!email) {
          continue;
        }
        if (email.setFlags(message, "list")) {
          changedEmails.push(email);
        }
        pendingItemIDs.delete(id);
      }
      await this.saveMessagesWritablePropsLocally(changedEmails);
      if (!pendingItemIDs.size) {
        paginationComplete = true;
        break;
      }
      let nextOffset = result.RootFolder?.IndexedPagingOffset;
      if (typeof nextOffset === "number" && nextOffset > request.Body.Paging.Offset) {
        request.Body.Paging.Offset = nextOffset;
      } else {
        request.Body.Paging.Offset += messages.length;
      }
      let includesLast = result?.RootFolder?.IncludesLastItemInRange;
      if (includesLast === true || includesLast === "true") {
        paginationComplete = true;
        break;
      }
      let totalCount = result?.RootFolder?.TotalItemsInView;
      if (typeof totalCount === "number" && request.Body.Paging.Offset >= totalCount) {
        paginationComplete = true;
        break;
      }
      if (messages.length < kMaxFetchCount && result?.RootFolder?.IncludesLastItemInRange !== false) {
        paginationComplete = true;
        break;
      }
    }
    if (!paginationComplete) {
      return;
    }
    this.attachmentFlagsSynced = true;
    await this.storage.saveFolder(this);
    this.notifyObservers();
  }

  /** Server-side AQS search; returns headers for matching messages (also saved locally). */
  async searchMessages(queryString: string, maxResults = 50): Promise<ArrayColl<OWAEMail>> {
    if (!queryString?.trim() || !this.id) {
      return new ArrayColl<OWAEMail>();
    }
    let result = await this.account.callOWA(
      owaFindMsgsByQueryRequest(this.id, queryString.trim(), maxResults));
    let messages = result?.RootFolder?.Items ?? [];
    let newMessageIDs: string[] = [];
    let found = new ArrayColl<OWAEMail>();
    for (let message of messages) {
      let id = sanitize.nonemptystring(message?.ItemId?.Id ?? message?.ItemId, "");
      if (!id) {
        continue;
      }
      let email = this.getEmailByItemID(id);
      if (email) {
        found.add(email);
      } else {
        newMessageIDs.push(id);
      }
    }
    let headers = await this.getNewMessageHeaders(newMessageIDs);
    found.addAll(headers);
    return found;
  }

  async getNewMessageHeaders(
    newMessageIDs: string[],
    defaultIsRead: boolean | null = null,
    preferDelegate = false,
  ): Promise<ArrayColl<OWAEMail>> {
    let newMsgs = new ArrayColl<OWAEMail>();
    // Deduplicate request IDs and skip ones already loaded (notification vs poll race).
    let ids = [...new Set(newMessageIDs.filter(Boolean))]
      .filter(id => !this.deletions.has(id) && !this.getEmailByItemID(id));
    if (!ids.length) {
      return newMsgs;
    }
    try {
      let getItems = (results: any): any[] => results?.ResponseMessages
        ? this.account.itemsFromResponses(results.ResponseMessages.Items ?? [])
        : ensureArray(results?.Items);
      let hasReadState = (item: any): boolean =>
        !!item && (Object.prototype.hasOwnProperty.call(item, "IsRead") || defaultIsRead != null);
      let getHeadersRequest = owaGetNewMsgHeadersRequest(ids);
      let results = preferDelegate && this.account.isDependentAccount && this.account.username
        ? await this.callFolderDelegateOWA(getHeadersRequest)
        : await this.callFolderSyncOWA(getHeadersRequest);
      let items = getItems(results);
      // ItemId без IsRead нельзя считать полноценным заголовком: новый объект
      // по умолчанию будет выглядеть непрочитанным и завысит список unread.
      let loadedIDs = new Set(items.filter(hasReadState).map(item =>
        sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "")));
      let missingIDs = ids.filter(id => !loadedIDs.has(id));
      // Explicit Logon и delegate-anchor могут видеть разные части shared-
      // mailbox. Повторяем только отсутствующие ItemIds в другом контексте,
      // чтобы счётчик не обновился раньше фактически показанных строк.
      let mailbox = this.account.username;
      if (missingIDs.length && this.account.isDependentAccount && mailbox) {
        if (!preferDelegate) {
          try {
            let delegateResults = await this.callFolderDelegateOWA(
              owaGetNewMsgHeadersRequest(missingIDs));
            items = items.concat(getItems(delegateResults));
          } catch (ex) {
            this.account.errorCallback(ex);
          }
          loadedIDs = new Set(items.filter(hasReadState).map(item =>
            sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "")));
          missingIDs = ids.filter(id => !loadedIDs.has(id));
        }
        if (missingIDs.length) {
          try {
            let explicitResults = await this.account.callOWA(
              owaGetNewMsgHeadersRequest(missingIDs), mailbox);
            items = items.concat(getItems(explicitResults));
          } catch (ex) {
            this.account.errorCallback(ex);
          }
        }
      }
      // Сначала разбираем всю страницу, затем сохраняем её одной транзакцией
      let unchanged: { id: string, item: any, email: OWAEMail }[] = [];
      let changed: { id: string, item: any, email: OWAEMail }[] = [];
      let created: { id: string, item: any, email: OWAEMail }[] = [];
      let createdIDs = new Set<string>();
      for (let item of items) {
        try {
          let id = sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "");
          if (!id || this.deletions.has(id)) {
            continue;
          }
          let existing = this.getEmailByItemID(id);
          if (!existing && !hasReadState(item)) {
            continue;
          }
          if (existing) {
            let header = Object.prototype.hasOwnProperty.call(item, "IsRead") || defaultIsRead == null
              ? item
              : { ...item, IsRead: defaultIsRead };
            if (existing.setFlags(header, "full")) {
              changed.push({ id, item, email: existing });
            } else {
              unchanged.push({ id, item, email: existing });
            }
            continue;
          }
          if (createdIDs.has(id)) {
            // Тот же ItemId пришёл и из основного, и из запасного запроса
            continue;
          }
          let header = Object.prototype.hasOwnProperty.call(item, "IsRead") || defaultIsRead == null
            ? item
            : { ...item, IsRead: defaultIsRead };
          let email = this.newEMail();
          email.fromJSON(header);
          created.push({ id, item, email });
          createdIDs.add(id);
        } catch (ex) {
          this.account.errorCallback(ex);
        }
      }
      let persisted = new Set<OWAEMail>(await this.persistEmailFlagsAll(
        changed.map(entry => entry.email), this.account.errorCallback));
      for (let { id, item, email } of [...unchanged, ...changed.filter(entry => persisted.has(entry.email))]) {
        try {
          this.markMetadataBackfillComplete(id, item, email);
          email.contact = computeEMailContact(email);
        } catch (ex) {
          this.account.errorCallback(ex);
        }
      }
      let saved = new Set(await this.saveMessagesMetadataLocally(
        created.map(entry => entry.email), this.account.errorCallback));
      for (let { id, item, email } of created) {
        if (!saved.has(email)) {
          continue;
        }
        try {
          // Another concurrent fetch may have inserted the same pID meanwhile.
          let raced = this.getEmailByItemID(id);
          if (raced && raced !== email) {
            continue;
          }
          this.markMetadataBackfillComplete(id, item, email);
          newMsgs.add(email);
        } catch (ex) {
          this.account.errorCallback(ex);
        }
      }
    } catch (ex) {
      this.account.errorCallback(ex);
    }
    return newMsgs;
  }

  /**
   * Обновляет серверный счётчик открытой папки и при необходимости её строки.
   * Переключение профиля раньше неявно запускало именно такой полный проход,
   * из-за чего обычная открытая папка могла оставаться на старом кеше.
   */
  async refreshMessages(itemIDs: string[], requireReadState = false): Promise<void> {
    let ids = [...new Set(itemIDs.filter(Boolean))];
    if (!ids.length) {
      return;
    }
    for (let id of ids) {
      this.invalidateMetadataBackfill(id);
    }
    let items: any[];
    try {
      let results = await this.account.callOWA(owaGetNewMsgHeadersRequest(ids));
      items = results.ResponseMessages
        ? this.account.itemsFromResponses(results.ResponseMessages.Items ?? [])
        : ensureArray(results?.Items);
    } catch (ex) {
      this.account.handleBackgroundSyncError(ex);
      return;
    }
    if (requireReadState && this.account.isDependentAccount && this.account.username) {
      let hasReadState = (item: any): boolean =>
        !!item && Object.prototype.hasOwnProperty.call(item, "IsRead");
      let loadedIDs = new Set(items.filter(hasReadState).map(item =>
        sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, "")));
      let missingIDs = ids.filter(id => !loadedIDs.has(id));
      if (missingIDs.length) {
        try {
          let fallbackResults = this.account.hasSharedFolderRoot
            ? await this.callFolderExplicitOWA(owaGetNewMsgHeadersRequest(missingIDs))
            : await this.callFolderDelegateOWA(owaGetNewMsgHeadersRequest(missingIDs));
          let fallbackItems = fallbackResults?.ResponseMessages
            ? this.account.itemsFromResponses(fallbackResults.ResponseMessages.Items ?? [])
            : ensureArray(fallbackResults?.Items);
          items = items.concat(fallbackItems);
        } catch (ex) {
          if (!(ex instanceof OWAError && ex.isSessionLimit)) {
            this.account.handleBackgroundSyncError(ex);
          }
        }
      }
    }
    let missingMessages: OWAEMail[] = [];
    /** Обновлённые письма сохраняются одной транзакцией после цикла */
    let updated: { id: string, item: any, email: OWAEMail }[] = [];
    let changed = false;
    for (let item of items ?? []) {
      let id = sanitize.nonemptystring(item?.ItemId?.Id ?? item?.ItemId, null);
      let email = id ? (this.getEmailByItemID(id) ?? this.account.getEmailByItemID(id)) : undefined;
      if (email) {
        try {
          let wasUnread = !email.isRead;
          let oldTagNames = email.tags.contents.map(tag => tag.name);
          email.fromJSON(item);
          updated.push({ id, item, email });
          let newTagNames = email.tags.contents.map(tag => tag.name);
          if (oldTagNames.length != newTagNames.length ||
              oldTagNames.some((name, i) => name != newTagNames[i])) {
            changed = true;
          }
          if (email.folder) {
            if (wasUnread && email.isRead) {
              email.folder.countUnread = Math.max(0, email.folder.countUnread - 1);
              email.folder.countNewArrived = Math.max(0, email.folder.countNewArrived - 1);
              if (email.folder != this) {
                email.folder.notifyObservers();
              }
              changed = true;
            } else if (!wasUnread && !email.isRead) {
              email.folder.countUnread++;
              if (email.folder != this) {
                email.folder.notifyObservers();
              }
              changed = true;
            }
          }
        } catch (ex) {
          this.account.errorCallback(ex);
        }
      } else if (id) {
        try {
          let newEmail = this.newEMail();
          newEmail.fromJSON(item);
          await newEmail.saveMetadataLocally();
          missingMessages.push(newEmail);
        } catch (ex) {
          this.account.errorCallback(ex);
        }
      }
    }
    if (updated.length) {
      // Категории и флаги видимой страницы — одна транзакция вместо 5–10
      // запросов к SQLite на каждое письмо, пока держится блокировка папки.
      let saved = new Set(await this.saveMessagesMetadataLocally(
        updated.map(entry => entry.email),
        ex => this.account.errorCallback(ex)));
      for (let entry of updated) {
        if (saved.has(entry.email)) {
          this.markMetadataBackfillComplete(entry.id, entry.item, entry.email);
        }
      }
    }
    if (missingMessages.length > 0) {
      this.addMessagesIfAbsent(missingMessages);
      this.downloadMessages(new ArrayColl(missingMessages))
        .catch(this.account.errorCallback);
      changed = true;
    }
    if (changed) {
      this.markCountsReconciled();
      this.notifyObservers();
    }
  }

  /** Adds messages that are not already present by Exchange ItemId. */
  addMessagesIfAbsent(msgs: Iterable<OWAEMail>): void {
    let additions: OWAEMail[] = [];
    let pendingIDs = new Set<string>();
    for (let msg of msgs) {
      let id = msg.itemID;
      if (!id) {
        additions.push(msg);
        continue;
      }
      if (pendingIDs.has(id)) {
        continue;
      }
      let existing = this.getEmailByItemID(id);
      if (!existing) {
        pendingIDs.add(id);
        additions.push(msg);
      }
    }
    if (additions.length) {
      this.messages.addAll(additions);
      // Свежие строки с серверным IsRead уточняют бейдж вверх: GetFolder может
      // отстать от FindItem/уведомления, и письма уже видны, а счётчик нулевой.
      // Только вверх — вниз бейдж ведёт сервер.
      let localUnread = this.localUnreadCount();
      if (localUnread > this.countUnread) {
        this.countUnread = localUnread;
        this.notifyObservers();
      }
    }
  }

  /** Drop in-memory duplicates from earlier notification/poll races (keep first). */
  dedupeMessagesByItemID(): void {
    let seen = new Set<string>();
    let dupes: OWAEMail[] = [];
    for (let msg of this.messages) {
      let id = msg.itemID;
      if (!id) {
        continue;
      }
      if (seen.has(id)) {
        dupes.push(msg);
      } else {
        seen.add(id);
      }
    }
    if (dupes.length) {
      this.messages.removeAll(dupes);
    }
  }

  /** Serialize notification ingest with FindItem/listMessages. */
  async withListMessagesLock<T>(fn: () => Promise<T>): Promise<T> {
    let lock = await this.listMessagesLock.lock();
    try {
      return await fn();
    } finally {
      lock.release();
    }
  }

  /** RowDeleted / Hierarchy: next recent sync should full-reconcile. */
  noteServerDeletes(): void {
    this.countTotalDecreased = true;
    this.dirty = true;
  }

  async downloadMessages(emails: Collection<OWAEMail>): Promise<Collection<OWAEMail>> {
    let downloadedEmail = new ArrayColl<OWAEMail>();
    let emailsToDownload = emails.contents;
    for (let i = 0; i < emailsToDownload.length; i += kMaxFetchCount) {
      let batch = emailsToDownload.slice(i, i + kMaxFetchCount);
      batch = batch.filter((email) => !email.downloadRunOnce.running);
      try {
        let results = await this.account.callOWA(
          owaDownloadMsgsRequest(batch),
          this.account.isDependentAccount ? this.account.username : undefined,
        );
        let items = results.ResponseMessages ? this.account.itemsFromResponses(results.ResponseMessages.Items) : results.Items;
        for (let item of items ?? []) {
          let email = emailsToDownload.find(email => email.itemID == item?.ItemId?.Id);
          if (email && !email.downloadComplete) {
            try {
              // The message can be moved or deleted between the header fetch
              // and this download, in which case Exchange omits MimeContent.
              let mimeBase64 = sanitize.nonemptystring(item.MimeContent?.Value);
              email.mime = base64ToUint8Array(mimeBase64);
              await email.parseMIME();
              await email.saveCompleteMessage();
              downloadedEmail.add(email);
            } catch (ex) {
              this.account.errorCallback(ex);
            }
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

  /**
   * Delta sync via SyncFolderItems (same model as EWS). Falls back to FindItem
   * when the server rejects the action.
   */
  async updateChangedMessages(): Promise<ArrayColl<OWAEMail>> {
    await this.readFolder();
    let lock = await this.listMessagesLock.lock();
    try {
      let isBaseline = typeof this.syncState != "string";
      let isNewMail = !!this.syncState || this.notifyNextSyncMessagesAsNew;
      let newMsgs = new ArrayColl<OWAEMail>();
      let includesLast = false;
      let changesProcessed = false;
      let syncState: string | null = typeof this.syncState == "string" ? this.syncState : null;
      // This loop holds `listMessagesLock`, and `Lock` has no timeout, so a
      // response that never reports the last item would wedge the folder for
      // the rest of the session. Bound it by page count and by a sync token
      // that stops advancing. A baseline pass (no token yet) enumerates the
      // whole folder, so it is additionally capped per pass — the token
      // persists and the next poll continues where this one stopped.
      let maxPages = isBaseline ? kDeltaBaselinePagesPerPass : kMaxSyncPages;
      for (let page = 0; !includesLast && page < maxPages; page++) {
        let result: any;
        try {
          result = await this.account.callOWA(
            owaSyncFolderItemsRequest(this.id, syncState, kMaxFetchCount));
        } catch (ex) {
          if (ex instanceof OWAError && ex.type == "ErrorInvalidSyncStateData") {
            this.syncState = null;
            syncState = null;
            isNewMail = false;
            await this.storage.saveFolder(this);
            result = await this.account.callOWA(
              owaSyncFolderItemsRequest(this.id, null, kMaxFetchCount));
          } else {
            throw ex;
          }
        }
        let changes = result?.Changes ?? result?.Body?.Changes ?? result;
        let newMessageIDs = (await Promise.all([
          this.forEachSyncChange(changes?.ReadFlagChange, this.processSyncReadFlagChange, true),
          this.forEachSyncChange(changes?.Update, this.processSyncUpdate, false),
          this.forEachSyncChange(changes?.Create, this.processSyncUpdate, false),
        ])).flat();
        let newMsgsInIteration = await this.getNewMessageHeaders(newMessageIDs);
        for (let msg of newMsgsInIteration) {
          msg.isNewArrived = isNewMail;
        }
        this.addMessagesIfAbsent(newMsgsInIteration);
        newMsgs.addAll(newMsgsInIteration);
        await this.forEachSyncChange(changes?.Delete, this.processSyncDelete, true);
        changesProcessed ||= ensureArray(changes?.ReadFlagChange).length > 0 ||
          ensureArray(changes?.Update).length > 0 ||
          ensureArray(changes?.Create).length > 0 ||
          ensureArray(changes?.Delete).length > 0;
        let unresolvedIDs = newMessageIDs.filter(id =>
          !this.deletions.has(id) && !this.getEmailByItemID(id));
        if (unresolvedIDs.length && this.shouldHoldDeltaToken(syncState)) {
          // GetItem не отдал часть заголовков (сессия истекла, throttling,
          // лимит сессий). Если сохранить новый токен, эти Create-события
          // исчезнут навсегда и в папке останется дыра. Держим старый токен:
          // следующий проход повторит ту же страницу изменений.
          this.dirty = true;
          return newMsgs;
        }
        this.deltaHeaderRetryState = null;
        this.deltaHeaderRetryCount = 0;
        let previousSyncState = syncState;
        syncState = sanitize.nonemptystring(result?.SyncState ?? changes?.SyncState, syncState);
        this.syncState = syncState;
        await this.storage.saveFolder(this);
        let last = result?.IncludesLastItemInRange ?? changes?.IncludesLastItemInRange;
        includesLast = last === true || last === "true";
        if (!includesLast && syncState === previousSyncState) {
          // The server did not hand out a new token, so the next request would
          // be byte-identical to this one.
          break;
        }
      }
      if (changesProcessed) {
        // Дельта уже поглотила все события до текущего токена, поэтому
        // счётчики папки после неё — серверная истина. Это снимает и признак
        // уменьшения TotalCount: удаления дошли потоком, полный обход не нужен.
        try {
          let counts = await this.callFolderSyncOWA(owaFolderCountsRequest(this.id));
          let raw = counts?.Folders?.[0];
          if (raw) {
            this.applyServerCounts(
              sanitize.integer(raw.TotalCount, this.countTotal),
              sanitize.integer(raw.UnreadCount, this.countUnread));
          }
        } catch (ex) {
          this.account.handleBackgroundSyncError(ex);
        }
        this.countTotalDecreased = false;
      }
      this.dirty = false;
      this.completeInitialSync();
      return newMsgs;
    } finally {
      lock.release();
    }
  }

  /** Можно ли ещё раз повторить страницу дельты с тем же токеном. */
  protected shouldHoldDeltaToken(syncState: string | null): boolean {
    let key = syncState ?? "";
    if (this.deltaHeaderRetryState !== key) {
      this.deltaHeaderRetryState = key;
      this.deltaHeaderRetryCount = 0;
    }
    this.deltaHeaderRetryCount++;
    return this.deltaHeaderRetryCount <= kDeltaHeaderRetryLimit;
  }

  protected syncChangeItem(change: any): any {
    return change?.Message ?? change?.MeetingRequest ?? change?.MeetingMessage
      ?? change?.Item ?? change;
  }

  protected async forEachSyncChange(
    changes: any,
    eachCallback: (email: OWAEMail, change: any) => Promise<void>,
    isDirectList: boolean,
  ): Promise<string[]> {
    let newIDs: string[] = [];
    for (let raw of ensureArray(changes)) {
      let change = isDirectList ? raw : this.syncChangeItem(raw);
      let id = sanitize.nonemptystring(change?.ItemId?.Id ?? change?.ItemId, "");
      if (!id || this.deletions.has(id)) {
        continue;
      }
      let email = this.getEmailByItemID(id);
      if (email) {
        await eachCallback.call(this, email, change);
      } else {
        newIDs.push(id);
      }
    }
    return newIDs;
  }

  protected applyServerFlagUpdate(
    email: OWAEMail,
    update: any,
    source: "full" | "list" | "partial" = "partial",
  ): boolean {
    let wasRead = email.isRead;
    let changed = email.setFlags(update, source);
    if (wasRead == email.isRead) {
      return changed;
    }
    if (email.isRead) {
      this.countUnread = Math.max(0, this.countUnread - 1);
      this.countNewArrived = Math.max(0, this.countNewArrived - 1);
    } else {
      this.countUnread++;
    }
    return changed;
  }

  protected async processSyncReadFlagChange(email: OWAEMail, change: any) {
    this.applyServerFlagUpdate(email, { IsRead: change.IsRead }, "partial");
    await email.saveWritablePropsLocally();
  }

  protected async processSyncUpdate(email: OWAEMail, update: any) {
    if (this.applyServerFlagUpdate(email, update, "list")) {
      await this.persistEmailFlags(email);
    }
  }

  protected async processSyncDelete(email: OWAEMail) {
    await email.deleteMessageLocally();
  }

  protected isSyncFolderItemsUnsupportedError(ex: unknown): boolean {
    if (!(ex instanceof OWAError)) {
      return false;
    }
    return ex.type == "ErrorInvalidRequest"
      || ex.type == "ErrorInvalidOperation"
      || /SyncFolderItems/i.test(ex.message)
      || /not supported/i.test(ex.message)
      || /не поддержива/i.test(ex.message);
  }

  /** Lists new messages and downloads them.
   *
   * Should be implemented as fast as possible (a few seconds),
   * so that the action can be repeated routinely every few minutes.
   * @param recentOnly read the first page even when folder counts are unchanged
   * @returns the new messages */
  async getNewMessages(recentOnly = false, background = false): Promise<Collection<OWAEMail>> {
    let sync = () => this.getNewMessagesUntracked(recentOnly);
    return background ? sync() : trackMailSync(sync);
  }

  private async getNewMessagesUntracked(recentOnly = false): Promise<Collection<OWAEMail>> {
    // Always hydrate from the local DB first. SyncFolderItems alone must not
    // replace the initial FindItem populate — that left shared Inboxes empty.
    await this.readFolder();
    this.dedupeMessagesByItemID();

    if (this.account.isDependentAccount) {
      try {
        await this.folderCountsChanged();
      } catch (ex) {
        if (!(ex instanceof OWAError && ex.isSessionLimit)) {
          this.account.errorCallback(ex);
        }
      }
    }

    // Delta sync (SyncFolderItems) runs from syncRecentArrivalsOnce for both
    // primary and shared mailboxes; this path stays on FindItem pages.
    if (typeof this.syncState == "string" && this.messages.isEmpty) {
      // Bad prior sync left a token with no messages — clear it.
      this.syncState = null;
      await this.storage.saveFolder(this);
    }

    if (this.account.isDependentAccount) {
      let newMsgs = await this.listMessages(true);
      if (!recentOnly && !newMsgs.hasItems && this.needsRecentRefresh()) {
        newMsgs = await this.listMessages(false, true);
      }
      if (recentOnly && this.needsFullReconcile()) {
        newMsgs.addAll(await this.listMessages(false, true));
      } else if (recentOnly && (this.isBehindServer() || this.unreadBehindServer())) {
        if (!newMsgs.hasItems) {
          newMsgs.addAll(await this.listMessages(true, true));
        }
      } else if (!recentOnly && this.countTotalDecreased) {
        newMsgs.addAll(await this.listMessages(false, true));
      }
      // If the recent page still left us empty but the server reports mail,
      // force a full FindItem reconcile (shared SortOrder quirks).
      if (!recentOnly && this.messages.isEmpty && this.countTotal > 0) {
        newMsgs = await this.listMessages(false, true);
      }
      return this.finishNewMessages(newMsgs, recentOnly);
    }
    let newMsgs = await this.listMessages(recentOnly);
    if (recentOnly && this.needsFullReconcile()) {
      newMsgs.addAll(await this.listMessages(false, true));
    } else if (recentOnly && (this.isBehindServer() || this.unreadBehindServer())) {
      if (!newMsgs.hasItems) {
        newMsgs.addAll(await this.listMessages(true, true));
      }
    } else if (this.isBehindServer()) {
      newMsgs = await this.listMessages(false, true);
    }
    if (!recentOnly && this.messages.isEmpty && this.countTotal > 0) {
      newMsgs = await this.listMessages(false, true);
    }
    return this.finishNewMessages(newMsgs, recentOnly);
  }

  /* Индекс по itemID вместо `find()`: функцию зовут в циклах по страницам
   * сервера и на каждое push-уведомление, и на больших папках это было O(n²).
   * Индекс сбрасывается при изменении списка писем, а смену itemID у письма
   * из папки сообщает `OWAEMail` (см. `onItemIDChanged`). */
  protected itemIDIndex: Map<string, OWAEMail> | null = null;
  /** Письма папки, которых нет в индексе: без itemID или с повторным itemID */
  protected itemIDUnindexed = new Set<OWAEMail>();
  protected itemIDIndexObserver: CollectionObserver<EMail> | null = null;

  getEmailByItemID(id: string): OWAEMail | undefined {
    if (!id) {
      return undefined;
    }
    let message = this.getItemIDIndex().get(id);
    return message?.itemID == id ? message : undefined;
  }

  protected getItemIDIndex(): Map<string, OWAEMail> {
    if (!this.itemIDIndexObserver) {
      let invalidate = () => {
        this.itemIDIndex = null;
      };
      this.itemIDIndexObserver = new class extends CollectionObserver<EMail> {
        added() {
          invalidate();
        }
        removed() {
          invalidate();
        }
      };
      this.messages.registerObserver(this.itemIDIndexObserver);
    }
    if (!this.itemIDIndex) {
      let index = new Map<string, OWAEMail>();
      this.itemIDUnindexed.clear();
      for (let message of this.messages.contents as OWAEMail[]) {
        // Первое совпадение, как раньше у `find()`
        if (message.itemID && !index.has(message.itemID)) {
          index.set(message.itemID, message);
        } else {
          this.itemIDUnindexed.add(message);
        }
      }
      this.itemIDIndex = index;
    }
    return this.itemIDIndex;
  }

  /** Вызывает `OWAEMail`, когда у письма меняется itemID */
  onItemIDChanged(message: OWAEMail, previousID: string | null): void {
    let index = this.itemIDIndex;
    if (!index) {
      return;
    }
    let isMember = (previousID && index.get(previousID) === message) || this.itemIDUnindexed.has(message);
    if (!isMember) {
      return; // письмо ещё не в папке — индекс обновится, когда его добавят
    }
    if (previousID && index.get(previousID) === message) {
      // Под старым ключом могло стоять и другое письмо с тем же itemID
      this.itemIDIndex = null;
      return;
    }
    this.itemIDUnindexed.delete(message);
    if (message.itemID && !index.has(message.itemID)) {
      index.set(message.itemID, message);
    } else {
      this.itemIDUnindexed.add(message);
    }
  }

  /**
   * Заполняет стрелки ответа/пересылки для строк кеша, не добавляя нестабильные
   * свойства обратно в FindItem. Обогащение выполняется необязательно: сервер,
   * отклонивший дополнительные поля GetItem, всё равно должен синхронизировать почту.
   */
  protected backfillMessageActionFlags(): void {
    let delay = this.account.isDependentAccount
      ? kActionFlagsBackfillDelaySharedMs
      : kActionFlagsBackfillDelayMs;
    this.scheduleActionFlagsBackfill(delay);
  }

  protected scheduleActionFlagsBackfill(delayMs: number): void {
    if (this.actionFlagsBackfillTimer) {
      clearTimeout(this.actionFlagsBackfillTimer);
    }
    this.actionFlagsBackfillTimer = setTimeout(() => {
      this.actionFlagsBackfillTimer = null;
      void this.runActionFlagsBackfillWhenIdle().catch(() => undefined);
    }, delayMs);
  }

  protected async runActionFlagsBackfillWhenIdle(): Promise<void> {
    if (this.actionFlagsBackfillRunning || this.listMessagesLock.haveWaiting || this.visibleMetadataRefreshPromise) {
      this.scheduleActionFlagsBackfill(this.account.isDependentAccount ? 3_000 : 1_500);
      return;
    }
    let limit = this.account.isDependentAccount
      ? kActionFlagsBackfillLimitShared
      : kActionFlagsBackfillLimit;
    let messages = this.messagesNeedingMetadataBackfill(limit);
    if (!messages.length) {
      return;
    }
    this.actionFlagsBackfillRunning = true;
    try {
      await this.refreshMessageActionFlags(messages);
    } finally {
      this.actionFlagsBackfillRunning = false;
      if (this.messagesNeedingMetadataBackfill(1).length) {
        this.scheduleActionFlagsBackfill(this.categoryBackfillRetryDelayMs());
      }
    }
  }

  protected messagesNeedingMetadataBackfill(limit: number): EMail[] {
    return this.messages.contents
      .filter(message => {
        let id = message.pID == null ? "" : String(message.pID);
        return id && !this.actionFlagsCheckedIDs.has(id);
      })
      .slice(0, limit);
  }

  protected recentMessagesNeedCategoryRefresh(): boolean {
    let now = Date.now();
    return this.messages.contents.slice(0, kRecentCategoryRefreshCount).some(message => {
      if (message.tags.hasItems) {
        return false;
      }
      let id = message.pID == null ? "" : String(message.pID);
      if (!id || this.actionFlagsCheckedIDs.has(id)) {
        return false;
      }
      let received = message.received?.getTime() ?? message.sent?.getTime() ?? 0;
      return now - received <= kRecentCategoryGraceMs;
    });
  }

  protected categoryBackfillRetryDelayMs(): number {
    return this.account.isDependentAccount
      ? kCategoryBackfillRetrySharedMs
      : kCategoryBackfillRetryMs;
  }

  protected markActionFlagsChecked(id: string | null | undefined): void {
    if (id) {
      this.actionFlagsCheckedIDs.add(id);
    }
  }

  invalidateMetadataBackfill(id: string | null | undefined): void {
    if (id) {
      this.actionFlagsCheckedIDs.delete(id);
    }
  }

  /**
   * Сохраняет флаги/метки после setFlags. saveWritableProps и save() уже
   * вызывают saveTags — отдельный saveMessageTags не нужен и падает без dbID.
   */
  protected async persistEmailFlags(email: OWAEMail): Promise<void> {
    if (!email.dbID) {
      await email.saveMetadataLocally();
    } else {
      await email.saveWritablePropsLocally();
    }
  }

  /**
   * `persistEmailFlags()` для страницы писем: одна транзакция вместо
   * 5–10 запросов на письмо. Если пакет не удался, письма сохраняются
   * по одному, как раньше.
   * @param onError Без него первая ошибка прерывает сохранение и
   *   пробрасывается (как у цикла с `persistEmailFlags()`); с ним ошибка
   *   письма передаётся в onError, а остальные письма сохраняются.
   * @returns сохранённые письма в исходном порядке
   */
  protected async persistEmailFlagsAll(emails: OWAEMail[], onError?: (ex: unknown) => void): Promise<OWAEMail[]> {
    let storage = this.storage;
    if (emails.length > 1 && storage.saveMessagesMetadata && storage.saveMessagesWritableProps) {
      try {
        let unsaved = emails.filter(email => !email.dbID);
        let saved = emails.filter(email => !!email.dbID);
        if (unsaved.length) {
          await storage.saveMessagesMetadata(unsaved);
        }
        if (saved.length) {
          await storage.saveMessagesWritableProps(saved);
        }
        return emails;
      } catch {
        // По одному ниже: ошибка останется у своего письма
      }
    }
    let persisted: OWAEMail[] = [];
    for (let email of emails) {
      try {
        await this.persistEmailFlags(email);
        persisted.push(email);
      } catch (ex) {
        if (!onError) {
          throw ex;
        }
        onError(ex);
      }
    }
    return persisted;
  }

  /**
   * Письма без категорий остаются в очереди backfill: Exchange-правила часто
   * проставляют категории через несколько секунд после доставки.
   */
  protected markMetadataBackfillComplete(
    id: string | null | undefined,
    item: Record<string, any> | null | undefined,
    email: OWAEMail,
  ): void {
    if (!id) {
      return;
    }
    if (owaCategoriesPresent(item)) {
      this.markActionFlagsChecked(id);
      return;
    }
    if (owaCategoriesConfirmedAbsent(item)) {
      // GetItem без Categories = «нет меток». Для свежих писем это часто временно:
      // правила Exchange проставляют категории через несколько секунд.
      if (email.tags.hasItems) {
        this.markActionFlagsChecked(id);
        return;
      }
      let received = email.received?.getTime() ?? email.sent?.getTime() ?? 0;
      if (Date.now() - received > kRecentCategoryGraceMs) {
        this.markActionFlagsChecked(id);
      }
    }
  }

  protected actionFlagItemsFromResponse(result: any): any[] {
    if (result?.ResponseMessages?.Items) {
      return this.account.itemsFromResponses(result.ResponseMessages.Items);
    }
    if (result?.Items) {
      return ensureArray(result.Items);
    }
    return [];
  }

  protected async refreshMessageActionFlags(messages: EMail[]): Promise<void> {
    let ids = [...new Set(messages
      .map(message => message.pID == null ? "" : String(message.pID))
      .filter(Boolean))];
    let changed = false;
    for (let i = 0; i < ids.length; i += kMaxFetchCount) {
      let batch = ids.slice(i, i + kMaxFetchCount);
      let items: any[] = [];
      try {
        let result = await this.account.callOWA(owaGetMessageActionFlagsRequest(batch, true));
        items = this.actionFlagItemsFromResponse(result);
      } catch {
        try {
          let result = await this.account.callOWA(owaGetMessageActionFlagsRequest(batch, false));
          items = this.actionFlagItemsFromResponse(result);
        } catch {
          continue;
        }
      }
      let changedEmails: OWAEMail[] = [];
      let checked: { id: string, item: any, email: OWAEMail | undefined }[] = [];
      for (let id of batch) {
        let item = items.find(entry => sanitize.nonemptystring(entry?.ItemId?.Id ?? entry?.ItemId, "") == id);
        let email = this.getEmailByItemID(id);
        if (email && item && email.setFlags(item, "full")) {
          changedEmails.push(email);
        }
        checked.push({ id, item, email });
      }
      await this.persistEmailFlagsAll(changedEmails);
      if (changedEmails.length) {
        changed = true;
      }
      for (let { id, item, email } of checked) {
        if (item && email) {
          this.markMetadataBackfillComplete(id, item, email);
        } else {
          this.markActionFlagsChecked(id);
        }
      }
    }
    if (changed) {
      this.notifyObservers();
    }
  }

  protected async moveOrCopyMessagesHere(
    action: "move" | "copy",
    messages: Collection<EMail>,
    _sameServer?: boolean,
    onProgress?: MailTransferProgressCallback,
  ) {
    // We can copy messages to and from shared folders for the main account,
    // but the messages all have to be from the same account.
    let sourceAccount = messages.first.folder.account;
    let sameServer = (sourceAccount.mainAccount ?? sourceAccount) == (this.account.mainAccount ?? this.account) &&
      messages.contents.every(msg => msg.folder.account == sourceAccount);
    if (!sameServer) {
      await super.moveOrCopyMessagesHere(action, messages, false, onProgress);
      return;
    }

    let sourceFolder = messages.first.folder;
    assert(sourceFolder, "Need source folder");
    assert(messages.contents.every(msg => msg.folder === sourceFolder), "All messages must be from the same folder");

    // Один MoveItem/CopyItem на пачку вместо запроса, перерисовки списка и
    // записи в БД на каждое письмо: при переносе сотен писем поштучный путь
    // загружал CPU и подвешивал интерфейс.
    let hardError: Error | null = null;
    let needItemIdFix: OWAEMail[] = [];
    let completed = 0;
    let allMessages = messages.contents as OWAEMail[];
    for (let i = 0; i < allMessages.length; i += kMoveItemBatchSize) {
      let batch = allMessages.slice(i, i + kMoveItemBatchSize);
      let withIDs = batch.filter(msg => !!msg.itemID);
      if (withIDs.length < batch.length) {
        hardError ??= new OWAError({ message: gt`This was deleted on the server` });
      }
      if (!withIDs.length) {
        continue;
      }
      let itemIDs = withIDs.map(msg => msg.itemID as string);
      if (action == "move") {
        for (let itemID of itemIDs) {
          sourceFolder.deletions.add(itemID);
        }
      }
      let movedIDs = new Set<string>();
      try {
        let { newItemIDs, errors } = await this.moveOrCopyMessagesReturningResults(action, withIDs);
        let succeeded: OWAEMail[] = [];
        let notFound: OWAEMail[] = [];
        for (let msg of withIDs) {
          let error = errors.get(msg);
          if (!error) {
            succeeded.push(msg);
          } else if (error.type == "ErrorItemNotFound" && action == "move") {
            notFound.push(msg);
          } else {
            hardError ??= error;
          }
        }
        if (action == "move") {
          for (let msg of [...succeeded, ...notFound]) {
            movedIDs.add(msg.itemID as string);
          }
          try {
            await this.applyServerMove(sourceFolder, succeeded, notFound, newItemIDs, needItemIdFix);
          } catch (ex) {
            hardError ??= ex instanceof Error ? ex : new Error(String(ex));
          }
        } else {
          // Copy leaves the source message untouched and creates a separate
          // item here. Queueing it for the ItemId repair would make the twin
          // search rewrite the *source*'s ItemId to the copy's and then delete
          // the copy locally. The next sync picks the new item up normally.
          this.countTotal += succeeded.length;
          this.countUnread += succeeded.filter(msg => !msg.isRead).length;
        }
        if (succeeded.length || notFound.length) {
          completed += succeeded.length + notFound.length;
          onProgress?.(completed);
        }
      } catch (ex) {
        hardError ??= ex instanceof Error ? ex : new Error(String(ex));
      } finally {
        if (action == "move") {
          for (let itemID of itemIDs) {
            if (movedIDs.has(itemID) && sourceFolder instanceof OWAFolder) {
              sourceFolder.releaseDeletionAfterGracePeriod(itemID);
            } else {
              sourceFolder.deletions.delete(itemID);
            }
          }
        }
      }
    }
    // Never block the UI on folder sync — that felt like a hang on Restore.
    if (needItemIdFix.length) {
      this.fixMovedItemIdsInBackground(needItemIdFix);
    }
    if (hardError) {
      throw hardError;
    }
  }

  /**
   * Локально отражает пачку, которую Exchange уже перенёс: убирает письма из
   * исходной папки, переносит счётчики и сохраняет метаданные одной
   * транзакцией. Наблюдатели папок уведомляются один раз на пачку.
   */
  protected async applyServerMove(
    sourceFolder: Folder,
    moved: OWAEMail[],
    notFound: OWAEMail[],
    newItemIDs: Map<string, string>,
    needItemIdFix: OWAEMail[],
  ): Promise<void> {
    if (!moved.length && !notFound.length) {
      return;
    }
    let sourceOWAFolder = sourceFolder instanceof OWAFolder ? sourceFolder : null;
    let saveError: unknown = null;
    sourceOWAFolder?.beginObserverMute();
    this.beginObserverMute();
    try {
      sourceFolder.messages.removeAll([...moved, ...notFound]);
      let unreadCount = moved.filter(msg => !msg.isRead).length;
      sourceFolder.countTotal = Math.max(0, sourceFolder.countTotal - moved.length);
      sourceFolder.countUnread = Math.max(0, sourceFolder.countUnread - unreadCount);
      this.countUnread += unreadCount;
      this.countTotal += moved.length;

      for (let msg of moved) {
        let newID = newItemIDs.get(msg.itemID as string);
        msg.isDeleted = false;
        msg.folder = this;
        if (newID) {
          msg.itemID = newID;
        } else {
          needItemIdFix.push(msg);
        }
        // Keep through the next FindItem reconciles so sync cannot wipe a
        // just-restored message before Exchange returns it in the listing.
        this.markPreservedMoved(msg);
        // A locally deleted header can retain the old completion flag even
        // though its row and MIME body are gone. Persist it as a header-only
        // message; its body will be downloaded when it is opened.
        if (msg.downloadComplete && !msg.dbID && !msg.rawText && !msg.rawHTMLDangerous) {
          msg.downloadComplete = false;
        }
      }
      // Сервер уже перенёс письма: показываем их в целевой папке, даже если
      // локальная запись не удалась, — следующая синхронизация её починит.
      await this.saveMessagesMetadataLocally(moved, ex => saveError ??= ex);
      this.addMessagesIfAbsent(moved);
      for (let msg of notFound) {
        await msg.deleteMessageLocally().catch(() => null);
      }
    } finally {
      this.endObserverMute();
      sourceOWAFolder?.endObserverMute();
      sourceFolder.notifyObservers();
      this.notifyObservers();
    }
    if (saveError) {
      throw saveError;
    }
  }

  /**
   * Stop listing an ItemId that we just moved or deleted.
   *
   * Exchange's FindItem is eventually consistent, so releasing the id as soon
   * as the request returns lets the very next scan pick the item up again and
   * resurrect it. Hold it for the same window `preserveMovedUntil` uses on the
   * target side.
   */
  releaseDeletionAfterGracePeriod(itemID: string | null | undefined): void {
    if (!itemID) {
      return;
    }
    let id = itemID;
    setTimeout(() => this.deletions.delete(id), kDeletionGracePeriodMs);
  }

  protected markPreservedMoved(msg: OWAEMail): void {
    let key = String(msg.dbID ?? msg.itemID ?? "");
    if (key) {
      this.preserveMovedUntil.set(key, Date.now() + 180_000);
    }
  }

  /** У письма может быть устаревший ItemId: его недавно перенесли без нового ID */
  protected mayHaveStaleItemID(messages: OWAEMail[] | undefined): boolean {
    return !!messages?.some(message => {
      let key = String(message.dbID ?? message.itemID ?? "");
      return !!key && (this.preserveMovedUntil.get(key) ?? 0) > Date.now();
    });
  }

  protected shouldPreserveMoved(email: OWAEMail): boolean {
    let key = String(email.dbID ?? email.itemID ?? "");
    if (!key) {
      return false;
    }
    let until = this.preserveMovedUntil.get(key);
    if (!until) {
      return false;
    }
    if (Date.now() > until) {
      this.preserveMovedUntil.delete(key);
      return false;
    }
    return true;
  }

  /** Background: refresh target folder and rewrite ItemIds after Move without ReturnNewItemIds. */
  protected fixMovedItemIdsInBackground(optimistic: OWAEMail[]): void {
    void this.fixMovedItemIds(optimistic).catch(ex => this.account.errorCallback(ex));
  }

  /** Awaitable ItemId repair for one or more messages after Move/Restore. */
  async ensureMovedItemId(msg: OWAEMail): Promise<void> {
    await this.fixMovedItemIds([msg]);
  }

  async fixMovedItemIds(optimistic: OWAEMail[]): Promise<void> {
    if (!optimistic.length) {
      return;
    }
    // Другие оптимистично перенесённые письма — не серверные двойники:
    // письма с одинаковой темой и отправителем иначе «чинили» бы друг друга.
    let skip = new Set<OWAEMail>(optimistic);
    // Prefer a cheap first-page FindItem over a full getNewMessages (can stall).
    let recent = this.indexMovedTwinCandidates(await this.listMessages(true, true));
    let local = this.indexMovedTwinCandidates(this.messages);
    let unresolved: OWAEMail[] = [];
    for (let moved of optimistic) {
      let twin = this.findIndexedTwin(moved, recent, skip) ?? this.findIndexedTwin(moved, local, skip);
      if (!twin) {
        unresolved.push(moved);
        continue;
      }
      await this.adoptMovedTwin(moved, twin, skip);
    }
    if (!unresolved.length) {
      return;
    }
    // Fallback: full delta may surface Creates. Один раз на все письма, а не
    // на каждое: при массовом переносе это были сотни полных синхронизаций.
    await this.getNewMessages(true);
    local = this.indexMovedTwinCandidates(this.messages);
    for (let moved of unresolved) {
      let twin = this.findIndexedTwin(moved, local, skip);
      if (twin) {
        await this.adoptMovedTwin(moved, twin, skip);
      }
    }
  }

  /** Переносит серверный ItemId двойника в оптимистичное письмо и убирает двойника. */
  protected async adoptMovedTwin(moved: OWAEMail, twin: OWAEMail, skip: Set<OWAEMail>): Promise<void> {
    skip.add(twin);
    if (moved.itemID != twin.itemID) {
      moved.itemID = twin.itemID;
      await moved.saveMetadataLocally();
      this.messages.remove(twin);
      await this.storage.deleteMessage(twin).catch(() => null);
    }
    this.markPreservedMoved(moved);
  }

  protected findMovedTwin(moved: OWAEMail, pool: { contents?: OWAEMail[] } | Iterable<OWAEMail>): OWAEMail | undefined {
    return this.findIndexedTwin(moved, this.indexMovedTwinCandidates(pool), new Set());
  }

  /** Индекс кандидатов-двойников по Message-ID и по теме с отправителем. */
  protected indexMovedTwinCandidates(pool: { contents?: OWAEMail[] } | Iterable<OWAEMail>): MovedTwinIndex {
    let list: OWAEMail[] = (pool as any).contents
      ?? (Array.isArray(pool) ? pool : [...(pool as Iterable<OWAEMail>)]);
    let index: MovedTwinIndex = { byMessageID: new Map(), bySubjectFrom: new Map() };
    for (let message of list) {
      if (!message.itemID) {
        continue;
      }
      if (message.id) {
        pushToIndex(index.byMessageID, message.id, message);
      }
      pushToIndex(index.bySubjectFrom, movedTwinKey(message), message);
    }
    return index;
  }

  /** Первый подходящий двойник в порядке списка, как прежний линейный поиск. */
  protected findIndexedTwin(moved: OWAEMail, index: MovedTwinIndex, skip: Set<OWAEMail>): OWAEMail | undefined {
    let usable = (m: OWAEMail) => m !== moved && !skip.has(m) && !!m.itemID;
    if (moved.id) {
      let byMid = index.byMessageID.get(moved.id)?.find(usable);
      if (byMid) {
        return byMid;
      }
    }
    let subject = (moved.subject || "").trim();
    let from = moved.from?.emailAddress?.toLowerCase() ?? "";
    let sent = moved.sent?.getTime() ?? 0;
    if (!subject && !from) {
      return undefined;
    }
    return index.bySubjectFrom.get(movedTwinKey(moved))?.find(m => {
      if (!usable(m)) {
        return false;
      }
      if (sent && m.sent && Math.abs(m.sent.getTime() - sent) > 2000) {
        return false;
      }
      return true;
    });
  }

  protected async moveOrCopyMessagesOnServer(action: "move" | "copy", messages: Collection<OWAEMail>) {
    await this.moveOrCopyMessagesReturningIDs(action, messages);
  }

  /**
   * One fast Move/Copy round-trip. ReturnNewItemIds often fails or stalls on
   * Exchange — we relocate locally immediately and fix ItemIds in background.
   * @returns old ItemId → new ItemId, for the messages the server reported.
   */
  protected async moveOrCopyMessagesReturningIDs(action: "move" | "copy", messages: Collection<OWAEMail>): Promise<Map<string, string>> {
    let withIDs = messages.contents.filter(msg => !!msg.itemID);
    if (!withIDs.length) {
      throw new OWAError({ message: gt`This was deleted on the server` });
    }
    let results = await this.callMoveOrCopyItems(action, withIDs);
    let responseItems = results?.ResponseMessages?.Items
      ?? (results?.ResponseClass || results?.ResponseCode ? [results] : []);
    for (let result of ensureArray(responseItems)) {
      if (result.ResponseClass == "Error") {
        throw new OWAError({ json: result });
      }
    }
    // Without ReturnNewItemIds the map is empty — callers relocate anyway.
    return this.extractMovedItemIds(withIDs, results);
  }

  /**
   * Как `moveOrCopyMessagesReturningIDs()`, но ошибка одного письма не
   * отменяет результат остальных: Exchange отвечает по элементу на каждый
   * ItemId, и пачка может перенестись частично.
   * @returns old ItemId → new ItemId для перенесённых писем и ошибки по письмам
   */
  protected async moveOrCopyMessagesReturningResults(action: "move" | "copy", withIDs: OWAEMail[]): Promise<{
    newItemIDs: Map<string, string>,
    errors: Map<OWAEMail, OWAError>,
  }> {
    let results = await this.callMoveOrCopyItems(action, withIDs);
    let responseItems = ensureArray(results?.ResponseMessages?.Items
      ?? (results?.ResponseClass || results?.ResponseCode ? [results] : []));
    let newItemIDs = new Map<string, string>();
    let errors = new Map<OWAEMail, OWAError>();
    if (responseItems.length != withIDs.length) {
      // Ответ не сопоставить с письмами: ошибка относится ко всей пачке.
      let error = responseItems.find(result => result?.ResponseClass == "Error");
      if (error) {
        throw new OWAError({ json: error });
      }
      return { newItemIDs, errors };
    }
    let succeeded: OWAEMail[] = [];
    let succeededResults: any[] = [];
    responseItems.forEach((result, index) => {
      if (result?.ResponseClass == "Error") {
        errors.set(withIDs[index], new OWAError({ json: result }));
      } else {
        succeeded.push(withIDs[index]);
        succeededResults.push(result);
      }
    });
    if (succeeded.length) {
      newItemIDs = this.extractMovedItemIds(succeeded, { ResponseMessages: { Items: succeededResults } });
    }
    return { newItemIDs, errors };
  }

  /** Один запрос MoveItem/CopyItem с откатом, если сервер не умеет ReturnNewItemIds. */
  protected async callMoveOrCopyItems(action: "move" | "copy", withIDs: OWAEMail[]): Promise<any> {
    let actionVerb = sanitize.translate(action, { move: "Move", copy: "Copy" }) as "Move" | "Copy";
    let sourceAccount = withIDs[0].folder.account;
    let results: any;
    if (sourceAccount.supportsReturnNewItemIds) {
      try {
        results = await sourceAccount.callOWA(
          owaMoveOrCopyMsgsIntoFolderRequest(actionVerb, this.id, withIDs, true));
      } catch (ex) {
        if (!isUnsupportedOptionError(ex)) {
          throw ex;
        }
        // Some shared / on-prem endpoints reject the option. Ask once, then
        // stop paying for the failed round trip on this account.
        sourceAccount.supportsReturnNewItemIds = false;
      }
    }
    if (!results) {
      results = await sourceAccount.callOWA(
        owaMoveOrCopyMsgsIntoFolderRequest(actionVerb, this.id, withIDs, false));
    }
    return results;
  }

  protected extractMovedItemIds(withIDs: OWAEMail[], results: any): Map<string, string> {
    let responseItems = results?.ResponseMessages?.Items
      ?? (results?.ResponseClass || results?.ResponseCode ? [results] : []);
    let newIDs = new Map<string, string>();
    let index = 0;
    for (let result of ensureArray(responseItems)) {
      if (result.ResponseClass == "Error") {
        throw new OWAError({ json: result });
      }
      let oldID = withIDs[index]?.itemID;
      let items = result?.Items;
      let first = Array.isArray(items) ? items[0] : items;
      let newID = sanitize.nonemptystring(
        first?.ItemId?.Id
        ?? first?.Message?.ItemId?.Id
        ?? result?.ItemId?.Id
        ?? result?.ItemId,
        null);
      if (oldID && newID) {
        newIDs.set(oldID, newID);
      }
      index++;
    }
    return newIDs;
  }

  async addMessage(message: EMail) {
    message.mime ??= await CreateMIME.getMIME(message);
    let owaMsg = message as OWAEMail;
    let mimeB64 = await blobToBase64(new Blob([message.mime]));

    // Re-save an existing draft via UpdateItem instead of creating orphans.
    if (owaMsg.itemID && message.isDraft) {
      let update = new OWAUpdateItemRequest(owaMsg.itemID, {
        MessageDisposition: "SaveOnly",
        ConflictResolution: "AlwaysOverwrite",
        SendCalendarInvitationsOrCancellations: "SendToNone",
        SuppressReadReceipts: true,
      });
      update.addField("Message", "MimeContent",
        { CharacterSet: "UTF-8", Value: mimeB64 }, "item:MimeContent");
      if (message.tags.hasItems) {
        update.addField("Message", "Categories",
          message.tags.contents.map(tag => tag.name), "item:Categories");
      }
      await this.account.callOWA(update);
      message.folder = this;
      await message.saveMetadataLocally();
      this.addMessagesIfAbsent([owaMsg]);
      return;
    }

    let request = new OWACreateItemRequest({ SavedItemFolderId: { __type: "TargetFolderId:#Exchange", BaseFolderId: { __type: "FolderId:#Exchange", Id: this.id } }, MessageDisposition: "SaveOnly" });
    request.addField("Message", "MimeContent", { CharacterSet: "UTF-8", Value: mimeB64 });
    if (message.tags.hasItems) {
      request.addField("Message", "Categories", message.tags.contents.map(tag => tag.name));
    }
    if (!message.isDraft) {
      request.addField("Message", "ExtendedProperty", [{ ExtendedFieldURI: { PropertyTag: MessageFlagsPidTag, PropertyType: "Integer" }, Value: "0" }]);
    }
    if (message.isStarred) {
      request.addField("Message", "Flag", {
        __type: "FlagType:#Exchange",
        CompleteDate: null,
        DueDate: null,
        StartDate: null,
        FlagStatus: "Flagged",
      });
    }
    request.addField("Message", "IsRead", message.isRead);
    let result = await this.account.callOWA(request);
    let itemID = sanitize.nonemptystring(
      result?.Items?.[0]?.ItemId?.Id
      ?? result?.ItemId?.Id
      ?? result?.ResponseMessages?.Items?.[0]?.Items?.[0]?.ItemId?.Id,
      null);
    if (itemID) {
      owaMsg.itemID = itemID;
    }
    message.folder = this;
    await message.saveMetadataLocally();
    this.addMessagesIfAbsent([owaMsg]);
  }

  async moveFolderHere(folder: OWAFolder) {
    let previousParent = folder.parent;
    await super.moveFolderHere(folder);
    try {
      await this.account.callOWA(owaMoveEntireFolderRequest(folder.id, this.id));
    } catch (ex) {
      if (folder.parent) {
        folder.parent.subFolders.remove(folder);
      } else {
        this.account.rootFolders.remove(folder);
      }
      folder.parent = previousParent;
      if (previousParent) {
        previousParent.subFolders.add(folder);
      } else {
        this.account.rootFolders.add(folder);
      }
      throw ex;
    }
    await folder.save();
  }

  async createSubFolder(name: string): Promise<OWAFolder> {
    let folder = await super.createSubFolder(name) as OWAFolder;
    try {
      let result = await this.account.callOWA(owaCreateNewSubFolderRequest(name, this.id));
      let folderID = sanitize.nonemptystring(result.Folders[0].FolderId.Id);
      let existing = this.account.folderMap.get(folderID)
        ?? (this.account.findFolder(candidate => candidate.id == folderID) as OWAFolder | null);
      if (existing && existing != folder) {
        this.subFolders.remove(folder);
        folder.parent = null;
        return existing;
      }
      folder.id = folderID;
      this.account.folderMap.set(folderID, folder);
      return folder;
    } catch (ex) {
      this.subFolders.remove(folder);
      folder.parent = null;
      throw ex;
    }
  }

  async rename(name: string) {
    await super.rename(name);
    await this.account.callOWA(owaRenameFolderRequest(name, this.id));
  }

  protected async deleteItOnServer() {
    await this.account.callOWA(owaDeleteFolderRequest(this.id));
  }

  override async markMessagesRead(messages: OWAEMail[], read: boolean): Promise<void> {
    let toUpdate = messages.filter(
      (msg): msg is OWAEMail => msg instanceof OWAEMail && (msg.isRead !== read || msg.hasPendingReadState(!read))
    );
    if (!toUpdate.length) {
      return;
    }
    let changedUnreadCount = 0;
    let versions = new Map<OWAEMail, number>();
    for (let msg of toUpdate) {
      let version = msg.beginPendingReadState(read);
      versions.set(msg, version);
      let wasRead = msg.isRead;
      msg.isRead = read;
      if (wasRead !== read) {
        changedUnreadCount++;
      }
      void msg.saveWritablePropsLocally().catch(() => null);
    }
    this.noteLocalReadMutation(this.countUnread + (read ? -changedUnreadCount : changedUnreadCount));
    if (changedUnreadCount > 0) {
      if (read) {
        this.countUnread = Math.max(0, this.countUnread - changedUnreadCount);
        this.countNewArrived = Math.max(0, this.countNewArrived - changedUnreadCount);
      } else {
        this.countUnread += changedUnreadCount;
      }
      this.notifyLocalMutationImmediately();
    }

    let withIDs = toUpdate.filter(msg => !!msg.itemID);
    if (!withIDs.length) {
      return;
    }

    const kMaxBatchSize = 50;
    let batches: OWAEMail[][] = [];
    for (let i = 0; i < withIDs.length; i += kMaxBatchSize) {
      batches.push(withIDs.slice(i, i + kMaxBatchSize));
    }

    let firstError: any = null;
    for (let batch of batches) {
      let itemIDs = batch.map(msg => msg.itemID as string);
      let request = new OWAUpdateItemRequest(itemIDs, {
        MessageDisposition: "SaveOnly",
        SendCalendarInvitationsOrCancellations: "SendToNone",
        SuppressReadReceipts: true,
      });
      request.addField("Message", "IsRead", read, "message:IsRead");
      try {
        await this.account.callOWA(request);
        for (let msg of batch) {
          let version = versions.get(msg);
          if (version !== undefined) {
            msg.commitPendingReadState(version);
          }
        }
      } catch (ex) {
        for (let msg of batch) {
          let version = versions.get(msg);
          if (version !== undefined) {
            msg.rollbackPendingReadState(version);
          }
        }
        if (!firstError) {
          firstError = ex;
        }
      }
    }
    if (firstError) {
      throw firstError;
    }
  }

  async markAllRead() {
    this.noteLocalReadMutation(0);
    let versions = new Map<OWAEMail, number>();
    for (let msg of this.messages) {
      if (msg instanceof OWAEMail && !msg.isRead) {
        versions.set(msg, msg.beginPendingReadState(true));
      }
    }
    await super.markAllRead();
    this.notifyLocalMutationImmediately();
    try {
      await this.account.callOWA(
        owaFolderMarkAllMsgsReadRequest(this.id, true),
        this.account.isDependentAccount ? this.account.username : undefined,
      );
      for (let [msg, version] of versions) {
        msg.commitPendingReadState(version);
      }
    } catch (ex) {
      for (let [msg, version] of versions) {
        msg.rollbackPendingReadState(version);
      }
      throw ex;
    }
  }

  async markAllUnread() {
    await super.markAllUnread();
    this.notifyLocalMutationImmediately();
    await this.account.callOWA(
      owaFolderMarkAllMsgsReadRequest(this.id, false),
      this.account.isDependentAccount ? this.account.username : undefined,
    );
  }

  async getSharedPersons(): Promise<ArrayColl<PersonUID>> {
    let result = await this.account.callOWA(owaGetPermissionsRequest(this.id));
    return getSharedPersons(result.Folders[0].PermissionSet.Permissions, this.account.emailAddress);
  }

  async getPermissions(): Promise<ExchangePermission[]> {
    let result = await this.account.callOWA(owaGetPermissionsRequest(this.id));
    return result.Folders[0].PermissionSet.Permissions.map(permission => new ExchangePermission(permission));
  }

  async setPermissions(permissions: ExchangePermission[]) {
    await this.account.callOWA(owaSetFolderPermissionsRequest(this.id, permissions));
  }
}
