<svelte:head>
  <title>{ appName }</title>
</svelte:head>
<svelte:window
  bind:outerWidth={windowWidth}
  on:resize={saveWindowSettingsDebounced}
  on:blur={onMainWindowBlur}
  on:visibilitychange={onMainWindowVisibilityChange}
  on:beforeunload={() => catchErrors(saveWindowSettings)}
  on:click|capture={(event) => catchErrors(() => onClickTopLevel(event))}
  on:keydown|capture={(event) => catchErrors(() => onGlobalShortcutKeydown(event))}
  on:keyup|capture={onGlobalShortcutKeyup}
  on:mousemove|capture={onGlobalPointerBoundaryChange}
  on:mouseup|capture={onGlobalPointerBoundaryChange}
  on:pointerdown|capture={onGlobalPointerBoundaryChange}
  on:pointermove|capture={onGlobalPointerBoundaryChange}
  on:pointerup|capture={onGlobalPointerBoundaryChange}
  on:pointercancel|capture={onGlobalPointerBoundaryChange}
  on:mousedown|capture={(event) => catchErrors(() => onCategoryShortcutMouseDown(event))} />

<vbox flex class="main-window"
  lang={getUILocale()}
  dir={rtl}
  class:mobile={$appGlobal.isMobile}
  class:desktop={!$appGlobal.isMobile}
  class:mail-mode={mailMode}
  class:widgets-enabled={$widgetsEnabled.value}
  class:widgets-expanded={$widgetsEnabled.value && $widgetsExpanded.value}
  class:ui-density-extra-compact={uiDensity == "extra-compact"}
  class:ui-density-compact={uiDensity == "compact"}
  class:ui-density-normal={uiDensity == "normal"}
  class:ui-density-large={uiDensity == "large"}
  on:pointerdown={onMainWindowPointerDown}>
  <PencilFilter style={interfaceStyle} />
  {#if !appGlobal.isMobile}
    <WindowHeader selectedApp={$selectedApp} />
  {/if}
  <hbox flex class="body-row">
    {#if !appGlobal.isMobile}
      <AppBar bind:selectedApp={$selectedApp} showApps={apps} />
    {/if}
    <vbox flex class="content-shell" on:pointerdown|capture={onContentPointerDown}>
      <NotificationBar notifications={$notifications} />
      {#if appGlobal.isMobile}
        <Router primary={false} {history}>
          <SplitterHorizontal name="sidebar" initialBottomRatio={0.7} hasTop={!!sidebar}>
            <vbox flex class="sidebar" slot="top">
              <svelte:component this={sidebar} />
            </vbox>
            <AppContentRoutes slot="bottom" />
          </SplitterHorizontal>
          <NavigationM />
        </Router>
      {:else if $selectedApp}
        <Router primary={false} {history}>
          {#key $widgetSplitterResetKey}
          <Splitter name="widgets"
            initialRightRatio={0.24}
            rightMinWidth={WIDGET_RAIL_WIDTH_PX + 200}
            hasRight={$widgetsEnabled.value}
            rightFixedWidth={$widgetsEnabled.value && !$widgetsExpanded.value ? WIDGET_COLLAPSED_WIDTH_PX : null}
            hideBar={true}
            onResize={onWidgetSplitterDragEnd}>
            <Splitter name="sidebar" initialRightRatio={0.25} hasRight={!!sidebar} slot="left">
              <AppContentRoutes slot="left"/>
              <vbox flex class="sidebar" slot="right">
                <svelte:component this={sidebar} />
              </vbox>
            </Splitter>
            <WidgetSidebar slot="right" />
          </Splitter>
          {/key}
        </Router>
      {/if}
    </vbox>
  </hbox>
  <ComposeFloatingLayer />
  <SendToast />
  <WhatsNewDialog bind:open={whatsNewOpen} title={$t`What's new`} releases={whatsNew} />
  {#if !appGlobal.isMobile}
    <AppTour ready={tourReady} blocked={whatsNewOpen} bind:open={tourOpen} />
  {/if}
</vbox>
<MeetBackground />
<JackdawChatBackground />
<ShareToChatDialog />
<MailInBackground />
<CalendarInBackground />
<WebAppsInBackground />

<script lang="ts">
  import { selectedApp, sidebarApp, apps, goTo, openApp, history } from "../AppsBar/selectedApp";
  import { appGlobal } from "../../logic/app";
  import { normalizeUIDensity, uiDensitySetting } from "../Settings/Global/uiDensity";
  // #if [!WEBMAIL]
  import { getStartObjects as getDesktopStartObjects, isDemoMode, loginOnStartup as loginDesktopOnStartup } from "../../logic/startup";
  import { predefinedConfig } from "../../logic/Mail/AutoConfig/predefinedConfig";
  // #else
  import { getStartObjects as getWebMailStartObjects, loginOnStartup as loginWebMailOnStartup } from "../../logic/WebMail/startup";
  // #endif
  import { notifications } from "./Notification";
  import { loadStartObjects } from "./startObjectsNotice";
  import { selectedAccount } from "../Mail/Selected";
  import { restoreSelectedWorkspace } from "./Selected";
  import {
    applyCategoryShortcut,
    type CategoryShortcutTarget,
    findCategoryShortcut,
    keyboardCategoryShortcutFromEvent,
    KeyboardCategoryShortcutPressGuard,
    mouseCategoryShortcutFromEvent,
  } from "../Mail/CategoryShortcuts";
  import {
    KeyboardShortcutPressGuard,
    findKeyboardShortcut,
    isReservedKeyboardShortcut,
    isModifierOnlyKeyboardShortcut,
    keyboardShortcutFromEvent,
  } from "../Keyboard/KeyboardShortcuts";
  import {
    canExecuteConfigurableMailAction,
    executeConfigurableMailAction,
  } from "../Mail/Message/MessageKeyboard";
  import { isConfigurableKeyboardActionId } from "../Keyboard/KeyboardActions";
  import { globalKeyCommand } from "../Keyboard/globalKeys";
  import { isOverlayOpen, isTypingTarget } from "../Keyboard/objectKeys";
  import { isMacPlatform } from "../Mail/Message/messageZoom";
  import { focusSearch } from "./NativeMenu";
  import { openSettingsCategoryByID } from "../Settings/Window/CategoriesUtils";
  import { getLocalStorage } from "../Util/LocalStorage";
  import { loadApps, disableAppsBasedOnFeaturesXML } from "../AppsBar/loadApps";
  import {
    handleNativeComposeWindowClosed,
    handleNativeMessageWindowReply,
    mailApp,
    sendNativeComposeWindow,
  } from "../Mail/MailJackdawApp";
  import { meetApp } from "../Meet/MeetJackdawApp";
  import { categoriesLoaded } from "../Settings/SettingsCategories";
  import { applyColors } from "../Settings/Global/AppThemeColors";
  import { applyThemeAttribute } from "../Settings/Global/themeAttribute";
  import { applyStyleAttribute, interfaceStyleSetting, normalizeInterfaceStyle } from "../Settings/Global/ledgerStyle";
  import PencilFilter from "../Shared/PencilFilter.svelte";
  import AppBar from "../AppsBar/AppBar.svelte";
  import AppContentRoutes from "../AppsBar/AppContentRoutes.svelte";
  import NotificationBar from "./NotificationBar.svelte";
  import WindowHeader from "./WindowHeader.svelte";
  import NavigationM from "./NavigationM.svelte";
  import Splitter from "../Shared/Splitter.svelte";
  import SplitterHorizontal from "../Shared/SplitterHorizontal.svelte";
  import MailInBackground from "../Mail/MailInBackground.svelte";
  import ComposeFloatingLayer from "../Mail/Composer/ComposeFloatingLayer.svelte";
  import SendToast from "../Mail/SendLater/SendToast.svelte";
  import { startSendQueue } from "../Mail/SendLater/sendQueue";
  import CalendarInBackground from "../Calendar/CalendarInBackground.svelte";
  import MeetBackground from "../Meet/MeetBackground.svelte";
  import JackdawChatBackground from "../Chat/JackdawChatBackground.svelte";
  import ShareToChatDialog from "../Chat/ShareToChatDialog.svelte";
  import WebAppsInBackground from "../WebApps/Runner/WebAppsInBackground.svelte";
  import WidgetSidebar from "../Widgets/WidgetSidebar.svelte";
  import {
    activeWidgetIdSetting,
    getWidgetWebSettings,
    normalizeWidgetList,
    updateWidgetSettings,
    widgetsEnabled,
    widgetsExpanded,
    widgetsListSetting,
    WIDGET_COLLAPSED_WIDTH_PX,
    WIDGET_RAIL_WIDTH_PX,
    widgetSplitterResetKey,
  } from "../Widgets/widgetState";
  import { catchErrors, backgroundError } from "../Util/error";
  import {
    consumeMailWebViewPointerReleasePending,
    consumeMailWebViewPointerReleaseClick,
    clearMailWebViewPointerActiveVisual,
    getMailWebViewPointerReleasePosition,
    isMailWebViewPointerButtonDown,
    isMailWebViewPointerSelectionGuardActive,
    markMailWebViewPointerMoved,
    markMailWebViewPointerMovedAfterRelease,
    markMailWebViewPointerReleased,
    setMailWebViewPointerButtonDown,
    setMailWebViewPointerActive,
    updatePaneFocusFromPointer,
  } from "./paneFocus";
  import { startUpdateNotificationWatcher } from "./UpdateNotification";
  import { startUsageStatsPing } from "./usageStats";
  import { assert } from "../../logic/util/util";
  import { searchContacts } from "../../logic/Contacts/Search";
  import type { ComposeWindowPerson } from "../../logic/Mail/Composer/ComposeWindowProtocol";
  import type { MessageWindowPayload, MessageWindowReplyMode } from "../../logic/Mail/MessageWindowProtocol";
  import { getUILocale, locale, t } from "../../l10n/l10n";
  import { rtlLocales } from "../../l10n/list";
  import { appName, appVersion } from "../../logic/build";
  import { takeReleasesAfterUpdate, type Release } from "../../logic/WhatsNew/whatsNew";
  import WhatsNewDialog from "../Shared/WhatsNewDialog.svelte";
  import AppTour from "../Shared/Tour/AppTour.svelte";
  import { initTours } from "../../logic/Tour/tour";
  import { hasProFeature } from "../../logic/Billing/ProEntitlement";
  import { openExternalURL } from "../../logic/util/os-integration";
  import { onDestroy, onMount } from "svelte";
  import debounce from "lodash/debounce";
  import { Router } from "svelte-navigator";
  import { handleNativeMenuActionWithErrors, subscribeToNativeMenuActions, syncNativeMenuLabels } from "./NativeMenu";
  // #if [MOBILE]
  import { SplashScreen } from '@capacitor/splash-screen';
  // #endif

  // $: sidebarApp = $apps.filter(app => app.showSidebar).first; // TODO watch `app` property changes
  $: $sidebarApp = $meetApp.showSidebar ? meetApp : null;
  $: sidebar = $sidebarApp?.sidebar;
  $: mailMode = $selectedApp?.id == "mail" || $selectedApp?.id == "mail-write" || $selectedApp?.id == "settings";
  $: uiDensity = normalizeUIDensity($uiDensitySetting.value);
  $: rtl = rtlLocales.includes(getUILocale()) ? 'rtl' : null;
  categoriesLoaded; /* make sure to import the file, so that that categories load */

  function onWidgetSplitterDragEnd() {
    let id = activeWidgetIdSetting.value;
    if (!id) {
      return;
    }
    let entry = normalizeWidgetList(widgetsListSetting.value).find(w => w.id === id);
    if (entry && getWidgetWebSettings(entry).customWidthPx != null) {
      updateWidgetSettings(id, { customWidthPx: null });
    }
  }

  onMount(() => {
    // На момент создания подписки `.main-window` ещё не существует в DOM.
    // Повторно применяем сохранённые цвета после монтирования оболочки.
    applyColors(colorsSetting.value);
    return catchErrors(onLoad);
  });

  onMount(() => {
    syncNativeMenuLabels();
    const unsubscribeLocale = locale.subscribe(syncNativeMenuLabels);
    const unsubscribeNativeMenu = subscribeToNativeMenuActions(handleNativeMenuActionWithErrors);
    const nativeAPI = (window as any).api;
    const unsubscribeComposeWindow = typeof nativeAPI?.onComposeWindowClosed === "function"
      ? nativeAPI.onComposeWindowClosed(handleNativeComposeWindowClosed)
      : () => {};
    const unsubscribeComposeWindowSend = typeof nativeAPI?.onComposeWindowSendRequest === "function"
      ? nativeAPI.onComposeWindowSendRequest((requestID, windowID, payload) => {
          void (async () => {
            let result: { ok: true } | { ok: false; errorMessage: string } = { ok: true };
            try {
              await sendNativeComposeWindow(windowID, payload);
            } catch (ex) {
              result = {
                ok: false,
                errorMessage: ex instanceof Error ? ex.message : "Could not send the message",
              };
            }
            nativeAPI.respondToComposeWindowSend(requestID, result);
          })();
        })
      : () => {};
    const unsubscribeComposeWindowSearch = typeof nativeAPI?.onComposeWindowSearchContactsRequest === "function"
      ? nativeAPI.onComposeWindowSearchContactsRequest((requestID, _windowID, searchText) => {
          void (async () => {
            let result: ComposeWindowPerson[] = [];
            try {
              let matches = await searchContacts(searchText, () => false);
              result = matches.map(person => ({
                emailAddress: person.emailAddress,
                name: person.name ?? null,
              }));
            } catch (_ex) {
              // The detached window can continue with local results.
            }
            nativeAPI.respondToComposeWindowSearchContacts(requestID, result);
          })();
        })
      : () => {};
    const unsubscribeMessageWindowReply = typeof nativeAPI?.onMessageWindowReplyRequest === "function"
      ? nativeAPI.onMessageWindowReplyRequest((windowID: string, mode: MessageWindowReplyMode, payload: MessageWindowPayload) => {
          void catchErrors(() => handleNativeMessageWindowReply(mode, payload, windowID));
        })
      : () => {};
    return () => {
      unsubscribeLocale();
      unsubscribeNativeMenu();
      unsubscribeComposeWindow();
      unsubscribeComposeWindowSend();
      unsubscribeComposeWindowSearch();
      unsubscribeMessageWindowReply();
    };
  });

  async function onLoad() {
    loadApps();
    openApp(mailApp, {});
    // #if [MOBILE]
    SplashScreen.hide();
    // #endif
    // #if [!WEBMAIL]
    // Если база занята дольше, чем ждут повторы, — ошибка с кнопкой «Повторить»,
    // и остальной запуск выполнится после успешной загрузки
    await loadStartObjects(getDesktopStartObjects, afterStartObjects);
    // #else
    await getWebMailStartObjects();
    await afterStartObjects();
    // #endif
  }

  async function afterStartObjects() {
    await startup();
    restoreSelectedWorkspace(appGlobal.workspaces);
    changeTheme($themeSetting.value);
    await disableAppsBasedOnFeaturesXML();
  }

  async function startup() {
    // #if [!WEBMAIL]
    if (isDemoMode()) {
      const { testDataOn } = await import("../../logic/testData");
      const { unlockProForDemo } = await import("../../logic/Billing/ProEntitlement");
      unlockProForDemo();
      const { useMemoryMailSearch } = await import("../../logic/Mail/Store/setStorage");
      const { MemorySearchEMail } = await import("../../logic/Mail/Store/MemorySearchEMail");
      useMemoryMailSearch(() => new MemorySearchEMail());
      const { isShowcaseRequested, showcaseDataOn } = await import("../../logic/showcaseData");
      if (isShowcaseRequested()) {
        // Витрина для снимков экрана: правдоподобные данные на языке интерфейса
        await showcaseDataOn();
      } else {
        await testDataOn();
      }
      $selectedAccount = appGlobal.emailAccounts.first;
      return;
    }
    // #endif
    startUpdateNotificationWatcher();
    showWhatsNew();
    // #if [!WEBMAIL]
    initTours(!appGlobal.emailAccounts.isEmpty, hasProFeature("reports"));
    tourReady = true;
    // #endif
    startUsageStatsPing();
    if (appGlobal.emailAccounts.isEmpty && appGlobal.chatAccounts.isEmpty) {
      await setup();
    } else {
      // #if [!WEBMAIL]
      await loginDesktopOnStartup(console.error);
      // #else
      await loginWebMailOnStartup(console.error);
      // #endif
      // Письма, отложенные до перезапуска или запланированные на «пока было закрыто»
      void startSendQueue();
      // Setting $selectedApp late would overwrite commandline/URL handlers
      $selectedAccount = appGlobal.emailAccounts.first;
      // `MailApp` selects the inbox, once we read the folders
    }
  }

  let tourReady = false;
  let tourOpen = false;
  let whatsNew: Release[] = [];
  let whatsNewOpen = false;
  function showWhatsNew() {
    // Без аккаунтов и прошлой метки это чистая установка
    whatsNew = takeReleasesAfterUpdate(appVersion,
      !appGlobal.emailAccounts.isEmpty || !appGlobal.chatAccounts.isEmpty);
    whatsNewOpen = whatsNew.length > 0;
  }

  async function setup() {
    // #if [!WEBMAIL]
    let account = await predefinedConfig();
    if (account) {
      goTo("/setup/predefined", { account });
    } else {
      goTo("/setup/initial", {});
    }
    // #endif
  }

  let themeSetting = getLocalStorage("appearance.theme", "system");
  $: changeTheme($themeSetting.value);
  function changeTheme(theme: string) {
    if (!appGlobal?.remoteApp) {
      return;
    }
    assert(["system", "light", "dark", "gray"].includes(theme), $t`Bad theme name ` + theme);
    applyThemeAttribute(theme);
    // Серая тема — тёмная схема ОС с переопределённой палитрой (data-theme="gray")
    appGlobal.remoteApp.setTheme(theme == "gray" ? "dark" : theme);
  }
  // Оформление «Журнал» (data-style="ledger") — поверх любой темы, по умолчанию выключено
  $: interfaceStyle = normalizeInterfaceStyle($interfaceStyleSetting.value);
  $: applyStyleAttribute(interfaceStyle);
  let colorsSetting = getLocalStorage("appearance.colors", {});
  // Читаем актуальное значение при каждом уведомлении. Реактивная запись
  // `$colorsSetting.value` могла повторно применить старый набор цветов после
  // изменения его в настройках.
  let unsubscribeColors = colorsSetting.subscribe(setting => applyColors(setting.value));
  onDestroy(unsubscribeColors);

  let windowWidth: number;
  $: windowWidth, setSmall()
  function setSmall() {
    appGlobal.isSmall = windowWidth < 600;
  }

  function saveWindowSettings() {
    if (appGlobal.isMobile || document.hidden) {
      return;
    }
    let windowSizeSetting = getLocalStorage("window.size", []);
    let windowPositionSetting = getLocalStorage("window.position", []);
    windowSizeSetting.value = [ window.outerWidth, window.outerHeight ];
    windowPositionSetting.value = [ window.screenX, window.screenY ];
  }
  const saveWindowSettingsDebounced = debounce(() => catchErrors(saveWindowSettings), 1000);
  const pressedCategoryShortcutCodes = new KeyboardCategoryShortcutPressGuard();
  const pressedConfiguredShortcutCodes = new KeyboardShortcutPressGuard();
  let configuredShortcutExecutionInProgress = false;

  function clearPressedCategoryShortcutCodes(): void {
    pressedCategoryShortcutCodes.clear();
    pressedConfiguredShortcutCodes.clear();
  }

  function onMainWindowBlur(): void {
    clearPressedCategoryShortcutCodes();
    setMailWebViewPointerActive(false);
    catchErrors(saveWindowSettings);
  }

  function onMainWindowVisibilityChange(): void {
    clearPressedCategoryShortcutCodes();
    setMailWebViewPointerActive(false);
    catchErrors(saveWindowSettings);
  }

  function isMailWebViewPointerTarget(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest(".message-display .body");
  }

  function isMailWebViewPointerPosition(event: MouseEvent | PointerEvent): boolean {
    if (isMailWebViewPointerTarget(event.target)) {
      return true;
    }
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
      return false;
    }
    return isMailWebViewPointerTarget(document.elementFromPoint(event.clientX, event.clientY));
  }

  function onGlobalPointerBoundaryChange(event: MouseEvent | PointerEvent): void {
    if (!document.body?.classList.contains("mail-webview-pointer-active")) {
      return;
    }
    if (event.type == "pointerdown" || event.type == "mousedown") {
      if (!isMailWebViewPointerPosition(event)) {
        setMailWebViewPointerActive(false);
      } else {
        setMailWebViewPointerButtonDown(true);
      }
      return;
    }
    if (event.type == "mouseup" || event.type == "pointerup" || event.type == "pointercancel") {
      // Во время выделения Chromium может отправить mouseup уже над левой
      // панелью. Сохраняем точку отпускания и не возвращаем hover на первом
      // mousemove, который часто приходит с теми же координатами.
      markMailWebViewPointerReleased(event.clientX, event.clientY);
      return;
    }
    let releasePosition = getMailWebViewPointerReleasePosition();
    if (releasePosition) {
      let hasMoved = Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
        && (Math.abs(event.clientX - releasePosition.clientX) > 2
          || Math.abs(event.clientY - releasePosition.clientY) > 2);
      if (!hasMoved) {
        return;
      }
      markMailWebViewPointerMovedAfterRelease();
    } else if (consumeMailWebViewPointerReleasePending()) {
      // Если отпускание пришло только из native input-event WebView, у него
      // нет координат окна. Игнорируем первый внешний mousemove, но сохраняем
      // защиту от запоздалого click.
      return;
    }
    if (isMailWebViewPointerButtonDown() || event.buttons != 0) {
      // Пока кнопка нажата, указатель всё ещё завершает выделение текста,
      // даже если native WebView уже перестал быть event.target оболочки.
      markMailWebViewPointerMoved();
      return;
    }
    /*
     * Нативный WebView может оставить :hover на последнем DOM-элементе
     * оболочки. Снимаем защиту только когда координаты действительно ушли
     * из тела письма; mouseup внутри WebView больше не возвращает stale-hover.
    */
    if (!isMailWebViewPointerPosition(event)) {
      if (isMailWebViewPointerSelectionGuardActive()) {
        // После ухода указателя больше нет смысла держать тяжёлые глобальные
        // CSS-правила активными, но pending-click ещё должен поглотить
        // запоздалый click на панели.
        clearMailWebViewPointerActiveVisual();
      } else {
        setMailWebViewPointerActive(false);
      }
    }
  }

  function onMainWindowPointerDown() {
    if (appGlobal.isMobile) {
      return;
    }
    // Время клика: если команда застрянет в очереди, она не заберёт фокус у другой программы
    (appGlobal.remoteApp.focusMainWindow ?? appGlobal.remoteApp.unminimizeMainWindow)?.(Date.now())
      .catch(backgroundError);
  }

  function onContentPointerDown(event: PointerEvent) {
    updatePaneFocusFromPointer(event);
  }

  function onGlobalShortcutKeydown(event: KeyboardEvent): void {
    // Пока идёт тур, горячие клавиши не трогают письма под затемнением
    if (tourOpen) {
      return;
    }
    if (onConfiguredShortcutKeydown(event)) {
      return;
    }
    if (onWindowShortcutKeydown(event)) {
      return;
    }
    void catchErrors(() => onCategoryShortcutKeydown(event));
  }

  /** Поиск (F3, Cmd+F) и список горячих клавиш («?»); в окне письма и в диалогах клавиши их */
  function onWindowShortcutKeydown(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || event.repeat) {
      return false;
    }
    let target = event.target;
    if (isOverlayOpen(target) ||
        (target instanceof Element && target.closest(".mail-composer-window"))) {
      return false;
    }
    let command = globalKeyCommand(event, { isMac: isMacPlatform(), typing: isTypingTarget(target) });
    if (!command) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    if (command == "search") {
      void catchErrors(focusSearch);
    } else if (command == "showShortcuts") {
      openSettingsCategoryByID("global-keyboard-shortcuts");
    }
    return true;
  }

  function onConfiguredShortcutKeydown(event: KeyboardEvent): boolean {
    if (!canHandleCategoryShortcut(event) || event.repeat || event.isComposing) {
      return false;
    }
    let shortcut = keyboardShortcutFromEvent(event);
    if (!shortcut || isModifierOnlyKeyboardShortcut(shortcut) || isReservedKeyboardShortcut(shortcut)) {
      return false;
    }
    // Категории были добавлены раньше универсальных назначений, поэтому
    // совпадающая комбинация всегда сохраняет приоритет уже существующей функции.
    if (findCategoryShortcut(shortcut)) {
      return false;
    }
    let actionId = findKeyboardShortcut(shortcut);
    if (!actionId || !isConfigurableKeyboardActionId(actionId) ||
        !canExecuteConfigurableMailAction(actionId)) {
      return false;
    }
    if (!pressedConfiguredShortcutCodes.claim(shortcut.code)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return true;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    if (configuredShortcutExecutionInProgress) {
      return true;
    }
    configuredShortcutExecutionInProgress = true;
    void catchErrors(async () => {
      try {
        await executeConfigurableMailAction(actionId);
      } finally {
        configuredShortcutExecutionInProgress = false;
      }
    });
    return true;
  }

  async function onCategoryShortcutKeydown(event: KeyboardEvent): Promise<void> {
    if (!canHandleCategoryShortcut(event) || event.repeat || event.isComposing) {
      return;
    }
    let shortcut = keyboardCategoryShortcutFromEvent(event);
    if (!shortcut) {
      return;
    }
    let target = findCategoryShortcut(shortcut);
    if (!target) {
      return;
    }
    if (!pressedCategoryShortcutCodes.claim(shortcut.code)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    await applyCategoryShortcutOnce(target);
  }

  async function applyCategoryShortcutOnce(target: CategoryShortcutTarget): Promise<void> {
    // Не ждём сервер: следующее нажатие не должно теряться; дубли гасит PressGuard
    await applyCategoryShortcut(target);
  }

  function onGlobalShortcutKeyup(event: KeyboardEvent): void {
    let code = event.code || event.key;
    if (code) {
      pressedConfiguredShortcutCodes.release(code);
      pressedCategoryShortcutCodes.release(code);
    }
  }

  async function onCategoryShortcutMouseDown(event: MouseEvent): Promise<void> {
    if (!canHandleCategoryShortcut(event)) {
      return;
    }
    let shortcut = mouseCategoryShortcutFromEvent(event);
    if (!shortcut) {
      return;
    }
    let target = findCategoryShortcut(shortcut);
    if (!target) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    await applyCategoryShortcutOnce(target);
  }

  function canHandleCategoryShortcut(event: Event): boolean {
    if ($selectedApp?.id != "mail" || event.defaultPrevented) {
      return false;
    }
    let target = event.target;
    if (!(target instanceof Element)) {
      return false;
    }
    return !target.closest(
      ".mail-composer-window, input, textarea, select, [contenteditable=true], [role=textbox]",
    );
  }

  async function onClickTopLevel(event: MouseEvent) {
    if (isMailWebViewReleaseClick(event)) {
      return;
    }
    let targetE = event.target as HTMLElement;
    let linkE = targetE.closest && targetE.closest("a[href]");
    let url = linkE?.getAttribute("href");
    if (!url) {
      return;
    }
    let urlObj: URL;
    try {
      urlObj = new URL(url);
    } catch {
      return;
    }
    let opensInNewWindow = linkE.getAttribute("target") == "_blank";
    let isMeetingURL = (urlObj.protocol == "http:" || urlObj.protocol == "https:")
      && appGlobal.meetAccounts.some(acc => {
        try {
          return acc.isMeetingURL(urlObj);
        } catch {
          return false;
        }
      });
    // Сохраняем прежний внешний сценарий для target=_blank у ссылок на встречи.
    if (opensInNewWindow && isMeetingURL) {
      return;
    }
    if ((urlObj.protocol == "http:" || urlObj.protocol == "https:")
      && !isMeetingURL) {
      event.stopPropagation();
      event.preventDefault();
      void openExternalURL(url).catch(backgroundError);
      return;
    }
    if (opensInNewWindow) {
      return;
    }
    // open internally
    let protocol = urlObj.protocol.replace(":", "");
    let urlEvent = new Event("url-" + protocol); // e.g. "url-mailto"
    (urlEvent as any).url = url;
    targetE.dispatchEvent(urlEvent);
    event.stopPropagation();
    event.preventDefault();
  }

  function isMailWebViewReleaseClick(event: MouseEvent): boolean {
    if (isMailWebViewPointerTarget(event.target)
      || !consumeMailWebViewPointerReleaseClick()) {
      return false;
    }
    // Защита активна только для запоздалого click после выделения: обычные
    // клики по панели после ухода указателя из письма должны работать как
    // раньше.
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    setMailWebViewPointerActive(false);
    return true;
  }
</script>

<style>
  .main-window:not(.mobile) {
    min-width: 640px;
    --chrome-inset-block: 4px;
    --appbar-column-width: 90px;
  }
  .main-window:not(.mobile) .body-row {
    background: transparent;
    min-height: 0;
  }
  .main-window:not(.mobile) .content-shell {
    position: relative;
    z-index: 1;
    color: var(--fg);
    margin-block: var(--chrome-inset-block);
    border-radius: var(--border-radius) 0 0 var(--border-radius);
    border: 1px solid var(--glass-border-subtle);
    border-block-start-color: transparent;
    box-shadow: none;
    overflow: hidden;
    min-width: 0;
  }
  .sidebar {
    box-shadow: inset 1px 0px 5px 0px rgba(0, 0, 0, 10%);
    z-index: 2;
  }

  /*
   * Chromium может сохранить :hover у строки на границе native WebView и
   * DOM-оболочки. Возвращаем строкам их обычный фон, пока указатель ещё
   * принадлежит телу письма, чтобы hover не выглядел как выбор письма.
   */
  :global(body.mail-webview-pointer-active) :global(.fast-list .row:not(.selected):hover > *) {
    background-color: var(--main-bg) !important;
    color: var(--main-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.fast-list .row.selected:hover > *) {
    background-color: var(--selected-bg) !important;
    color: var(--selected-fg) !important;
  }
  /*
   * В списке писем hover меняет не только фон строки: он также раскрывает
   * кнопки «переместить», «звезда» и «прочитано». Native WebView может
   * оставить такой hover на строке после drag-select, поэтому возвращаем
   * именно состояние списка писем, не скрывая постоянные метки и статусы.
   */
  :global(body.mail-webview-pointer-active) :global(.message-list .fast-list .row:not(.selected):hover > .message) {
    background-color: var(--main-bg) !important;
    color: var(--main-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.message-list .fast-list .row.selected:hover > .message) {
    background-color: var(--selected-bg) !important;
    color: var(--selected-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.message-list .fast-list .row:hover .move.button),
  :global(body.mail-webview-pointer-active) :global(.message-list .fast-list .row:hover .star:not(.starred)),
  :global(body.mail-webview-pointer-active) :global(.message-list .fast-list .row:hover .unread-dot:not(.unread)) {
    display: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.smart-view:hover:not(:disabled):not(.active)),
  :global(body.mail-webview-pointer-active) :global(.quick-folder:hover:not(.selected)),
  :global(body.mail-webview-pointer-active) :global(.account-row:hover:not(.selected)),
  :global(body.mail-webview-pointer-active) :global(.folder:hover:not(.selected)),
  :global(body.mail-webview-pointer-active) :global(.hidden-folder-row:hover) {
    background-color: transparent !important;
    color: inherit !important;
  }
  :global(body.mail-webview-pointer-active) :global(.folder-pane .fast-list .row:not(.selected):hover > *) {
    background-color: transparent !important;
    color: inherit !important;
  }
  :global(body.mail-webview-pointer-active) :global(.smart-view.active:hover:not(:disabled)),
  :global(body.mail-webview-pointer-active) :global(.quick-folder.selected:hover),
  :global(body.mail-webview-pointer-active) :global(.folder.selected:hover) {
    background: var(--selected-bg) !important;
    color: var(--selected-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.workspace:hover) {
    background-color: var(--leftbar-bg) !important;
    color: inherit !important;
  }
  :global(body.mail-webview-pointer-active) :global(.folder:hover .buttons),
  :global(body.mail-webview-pointer-active) :global(.account-row:hover .buttons) {
    display: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(#jackdaw-tooltip) {
    visibility: hidden !important;
  }

  /*
   * Состояние :hover/:focus-visible может остаться на кнопке верхней панели
   * после drag-select в native WebView. Это не действие пользователя, поэтому
   * на время выделения возвращаем панели её нейтральный вид, не меняя реальные
   * активные/выбранные состояния (например, активный фильтр).
   */
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:hover:not(:disabled)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:focus-visible:not(:disabled)) {
    background-color: transparent !important;
    transform: none !important;
    box-shadow: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:hover:not(:disabled):not(.on)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:focus-visible:not(:disabled):not(.on)) {
    color: var(--main-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn.danger:hover:not(:disabled)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn.danger:focus-visible:not(:disabled)) {
    color: var(--danger-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn.primary:hover:not(:disabled)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn.primary:focus-visible:not(:disabled)) {
    color: var(--toolbar-control-fg) !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:hover:not(:disabled) .ribbon-icon-default),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:focus-visible:not(:disabled) .ribbon-icon-default) {
    display: inline-flex !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:hover:not(:disabled) .ribbon-icon-hover),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:focus-visible:not(:disabled) .ribbon-icon-hover) {
    display: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:hover:not(:disabled) svg),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .ribbon-btn:focus-visible:not(:disabled) svg) {
    filter: none !important;
    transform: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .folder-pane-toggle:hover),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .search-filters-btn:hover:not(.active)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .create:hover:not(.disabled)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .mail-create-item-menu .menu-button:hover:not(:disabled)),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .quick-filters .pill:hover:not(.active)) {
    background-color: var(--toolbar-control-bg) !important;
    border-color: var(--toolbar-control-border) !important;
    color: var(--toolbar-control-fg) !important;
    transform: none !important;
    box-shadow: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .mail-toolbar .toolbar-customize .menu-button:hover:not(.disabled)) {
    background-color: transparent !important;
    border-color: transparent !important;
    color: var(--main-fg) !important;
    transform: none !important;
    box-shadow: none !important;
  }
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .message-list .mail-list-topic-separator:hover),
  :global(body.mail-webview-pointer-active) :global(.main-window.mail-mode .message-list .mail-list-topic-separator:focus-visible) {
    background-color: color-mix(in srgb, var(--main-fg) 6%, var(--main-bg)) !important;
    color: color-mix(in srgb, var(--main-fg) 68%, transparent) !important;
    outline: none !important;
  }
</style>
