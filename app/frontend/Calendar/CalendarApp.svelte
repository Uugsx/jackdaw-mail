<vbox flex class="calendar-app" bind:this={calendarEl}>
  <hbox flex>
    {#if $isCalendarListOpen}
      <CalendarList />
    {/if}
    <Splitter
      initialRightRatio={0.25}
      rightMinWidth={250}
      hasRight={!appGlobal.isMobile}
      >
      <vbox flex class="main" slot="left" class:mobile={$appGlobal.isMobile}>
        <MainView events={shownCalendarEvents} bind:start={$startDate} dateInterval={$dateIntervalSetting.value}>
          <hbox slot="top-left">
            {#if !$appGlobal.isMobile}
              <TitleBarLeft />
            {/if}
          </hbox>
          <TitleBarRight bind:dateInterval={dateIntervalSetting.value} slot="top-right" />
        </MainView>
      </vbox>
      <vbox flex class="sidebar" slot="right">
        {#if $selectedEvent && !appGlobal.isMobile}
          <ShowEvent event={$selectedEvent} />
        {:else if !appGlobal.isMobile}
          <EmptySelection
            title={$t`No event selected`}
            subtitle={$t`Select an event in the calendar, or create a new one.`}>
            <Button slot="actions"
              label={$t`New event`}
              icon={AddIcon}
              classes="primary"
              onClick={() => catchErrors(() => createNewEvent($selectedCalendar, $selectedDate ?? new Date(), false))} />
          </EmptySelection>
        {/if}
      </vbox>
    </Splitter>
  </hbox>
  {#if $appGlobal.isMobile}
    <CalendarViewBarM />
  {/if}
</vbox>

<svelte:window on:keydown={event => catchErrors(() => onSelectedEventKey(event))} />

<script lang="ts">
  import { isCalendarListOpen, selectedCalendar, selectedDate, selectedEvent, shownCalendarEvents, startDate, type DateInterval } from "./selected";
  import { appGlobal } from "../../logic/app";
  import CalendarList from "./CalendarList.svelte";
  import MainView from "./MainView.svelte";
  import CalendarViewBarM from "./MonthView/CalenderViewBarM.svelte";
  import TitleBarLeft from "./TitleBarLeft.svelte";
  import TitleBarRight from "./TitleBarRight.svelte";
  import ShowEvent from "./DisplayEvent/ShowEvent.svelte";
  import EmptySelection from "../Shared/EmptySelection.svelte";
  import Button from "../Shared/Button.svelte";
  import AddIcon from "lucide-svelte/icons/calendar-plus";
  import { createNewEvent } from "./event";
  import { catchErrors } from "../Util/error";
  import { gt, t } from "../../l10n/l10n";
  import { selectedApp } from "../AppsBar/selectedApp";
  import { calendarApp } from "./CalendarJackdawApp";
  import { openEvent } from "./open";
  import { canDeleteEvent, copyEvent, deleteEvent } from "./eventActions";
  import { askConfirm } from "../Shared/askConfirm";
  import { hasTextSelection, isControlTarget, isOverlayOpen, isTypingTarget, objectKeyCommand } from "../Keyboard/objectKeys";
  import { calendarPageDirection } from "./calendarKeys";
  import Splitter from "../Shared/Splitter.svelte";
  import { getLocalStorage } from "../Util/LocalStorage";

  // Календари могут загрузиться позже открытия раздела — выбираем первый, когда появится
  const calendars = appGlobal.calendars;
  $: if (!$selectedCalendar) { $selectedCalendar = $calendars.first; }

  let dateIntervalSetting = getLocalStorage("calendar.view", 2 as DateInterval);

  /**
   * ← → (и Page Up, Page Down) листают день, неделю или месяц, как кнопки «назад» и «вперёд» вида.
   * Нажимаем сами кнопки: у каждого вида свой шаг.
   */
  function onCalendarPageKey(event: KeyboardEvent): boolean {
    let direction = calendarPageDirection(event);
    if (!direction || event.defaultPrevented || $selectedApp?.id != calendarApp.id ||
        isTypingTarget(event.target) || isOverlayOpen(event.target) ||
        (event.target instanceof Element && event.target.closest("[role=tab], [role=radio], [role=listbox], [role=slider]"))) {
      return false;
    }
    let button = calendarEl?.querySelector<HTMLElement>(direction == "next" ? ".main .next-button" : ".main .previous-button");
    if (!button) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    button.click();
    return true;
  }

  let calendarEl: HTMLElement;

  /** Клавиши выделенного события, как в Outlook: Enter открывает, Delete удаляет, Cmd+C копирует, Esc снимает */
  async function onSelectedEventKey(event: KeyboardEvent) {
    if (onCalendarPageKey(event)) {
      return;
    }
    let calendarEvent = $selectedEvent;
    if (!calendarEvent || event.defaultPrevented || $selectedApp?.id != calendarApp.id ||
        isTypingTarget(event.target) || isControlTarget(event.target) || isOverlayOpen(event.target) || hasTextSelection()) {
      return;
    }
    let command = objectKeyCommand(event);
    if (!command || command == "cut") {
      return;
    }
    if (command == "delete" && !canDeleteEvent(calendarEvent)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (command == "copy") {
      await copyEvent(calendarEvent);
    } else if (command == "open") {
      openEvent(calendarEvent, true);
    } else if (command == "deselect") {
      $selectedEvent = null;
    } else if (command == "delete") {
      let confirmed = await askConfirm({
        title: gt`Delete this event?`,
        message: calendarEvent.title ?? "",
        confirmLabel: gt`Delete event`,
      });
      if (confirmed) {
        await deleteEvent(calendarEvent);
      }
    }
  }
</script>

<style>
  .main {
    margin: 0px 16px 16px 16px;
  }
  /* В узкой панели заголовок переносится на вторую строку, поэтому высота
     минимальная, а не фиксированная. */
  .main :global(.range-header) {
    min-height: 58px;
    flex-wrap: wrap;
    align-items: center;
  }
  .main.mobile {
    margin-inline-end: 0px;
  }
  .main.mobile :global(.range-header) {
    min-height: 36px;
  }
</style>
