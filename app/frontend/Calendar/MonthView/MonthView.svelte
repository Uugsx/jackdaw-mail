<vbox class="month-view" flex
  on:mousewheel={event => catchErrors(() => onScrollWheel(event))}>
  <hbox class="range-header">
    <slot name="top-left" />
    <hbox flex />
    <DateRange bind:date={start} dateInterval={showDays} />
    <hbox flex />
    <slot name="top-right" />
  </hbox>
  <grid flex class="month"
    on:swipeleft={onNextMonth}
    on:swiperight={onPreviousMonth}
    on:swipeup={onNextMonth}
    on:swipedown={onPreviousMonth}
    >
    {#each weekDays as day}
      <hbox class="weekday">
        {day.toLocaleDateString(getDateTimeLocale(), { weekday: "short" })}
      </hbox>
    {/each}
    {#each days as day}
      <vbox class="day"
        class:selected={day.getTime() == $selectedDate?.getTime()}
        >
        <DayLabel {day} />
        <DayCell start={day} events={filteredEvents} intervalInHours={24}
          withMonthOnFirst={true} withMonthOnMonday={true}
          on:celldblclick={(param) => newEventMenu.openMenu(param.detail.mouseEvent, param.detail.start)}
          on:cellcontextmenu={(param) => newEventMenu.openContextMenu(param.detail.mouseEvent, param.detail.start)} />
      </vbox>
    {/each}
  </grid>
</vbox>

<NewEventMenu bind:this={newEventMenu} />

<script lang="ts">
  import type { Event } from "../../../logic/Calendar/Event";
  import DayLabel from "./DayLabel.svelte";
  import DayCell from "./DayCell.svelte";
  import DateRange from "../DateRange.svelte";
  import NewEventMenu from "../NewEventMenu.svelte";
  import { selectedDate } from "../selected";
  import { getWeekDays } from "../../Util/date";
  import { catchErrors } from "../../Util/error";
  import { getDateTimeLocale } from "../../../l10n/l10n";
  import type { Collection } from "svelte-collections";

  export let start: Date;
  export let events: Collection<Event>;
  export let showDays = 35;

  let days: Date[] = [];
  let weekDays: Date[] = [];
  let filteredEvents: Collection<Event>;
  let newEventMenu: NewEventMenu;
  $: start, showDays, setDays();
  function setDays() {
    weekDays = getWeekDays(start);
    if (showDays == 35) {
      while (weekDays[6].getDate() > 7) {
        start.setDate(start.getDate() - 7);
        weekDays = getWeekDays(start);
      }
    }
    let startTime = weekDays[0]; // Always start with Monday
    let filterStart = new Date(startTime);
    days = [];
    for (let i = 0; i < showDays; i++) {
      days.push(new Date(startTime));
      startTime.setDate(startTime.getDate() + 1)
    }
    let filterEnd = startTime;
    filteredEvents = events.filterObservable(ev => ev.startTime && ev.startTime < filterEnd && filterStart < ev.endTime);
  }

  /** Тачпад и колесо шлют десятки событий за жест: копим сдвиг и листаем
   * не чаще одного месяца за паузу, иначе календарь улетает на годы. */
  const kWheelStepPx = 100;
  const kWheelLinePx = 40;
  const kWheelPausePx = 400;
  const kWheelCooldownMS = 350;
  let wheelAccumulated = 0;
  let wheelLockedUntil = 0;
  function onScrollWheel(event: WheelEvent) {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      return;
    }
    let delta = event.deltaY * (event.deltaMode == 1 ? kWheelLinePx : event.deltaMode == 2 ? kWheelPausePx : 1);
    let now = Date.now();
    if (now < wheelLockedUntil) {
      wheelAccumulated = 0;
      return;
    }
    if (wheelAccumulated * delta < 0) {
      wheelAccumulated = 0;
    }
    wheelAccumulated += delta;
    if (Math.abs(wheelAccumulated) < kWheelStepPx) {
      return;
    }
    const upDown = wheelAccumulated > 0 ? 1 : -1;
    wheelAccumulated = 0;
    wheelLockedUntil = now + kWheelCooldownMS;
    start.setDate(start.getDate() + showDays * upDown);
    start = start;
  }

  // <copied from="DateRange.svelte">
  function onNextMonth() {
    start.setDate(start.getDate() + (showDays == 35 ? 42 : showDays));
    start = start;
  }
  function onPreviousMonth() {
    start.setDate(start.getDate() - (showDays == 35 ? 28 : showDays));
    start = start;
  }
  // </copied>
</script>

<style>
  grid.month {
    display: grid;
    /* minmax(0, …): колонки не растягиваются по содержимому и не выталкивают сетку за край. */
    grid-template-columns: repeat(7, minmax(0, 1fr));
    grid-template-rows: max-content;
    grid-auto-rows: 1fr;
    border-right: 1px dotted var(--border);
    container-type: size;
  }
  .weekday {
    border-top: 1px dotted var(--border);
    border-left: 1px dotted var(--border);
    border-bottom: 1px dotted var(--border);
    padding: 4px 8px;
    color: #8B8B8B;
    opacity: 70%;
    letter-spacing: 0.378px;
    text-transform: uppercase;
    font-weight: 300;
  }
  @container (max-width: 420px) {
    .weekday {
      padding-inline: 4px;
    }
  }
  /* Колонка уже ~35px: «ПН» и «ВТ» иначе слипаются в одну строку букв. */
  @container (max-width: 260px) {
    .weekday {
      justify-content: center;
      min-width: 0;
      padding-inline: 0;
      overflow: hidden;
      font-size: 11px;
      letter-spacing: 0;
    }
  }
  .day {
    overflow: hidden;
  }
  .day.selected {
    background-color: #E9F5F4;
  }
  .day:hover:not(.selected) {
    background-color: #F1F9F8;
  }
  @media (prefers-color-scheme: dark) {
    .day.selected {
      background-color: #193D39;
    }
    .day:hover:not(.selected) {
      background-color: var(--hover-bg);
      color: var(--hover-fg);
    }
    .day.selected:hover {
      background-color: var(--selected-hover-bg);
      color: var(--selected-hover-fg);
    }
  }
  .month-view :global(.date-range) {
    font-weight: bold;
  }
  .month-view :global(.date-range .year) {
    font-weight: normal;
  }
</style>
