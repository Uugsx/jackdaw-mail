{#if open && step}
  <div class="tour" class:visible role="dialog" aria-modal="true"
    aria-labelledby="app-tour-title" aria-describedby="app-tour-text">
    <div class="shade" style:clip-path={clipPath}></div>
    <div class="ring" style={ringStyle}></div>
    <div class="card" bind:this={cardEl} style={cardStyle} on:keydown={onKeydown} tabindex="-1">
      <div class="count">{$t`${index + 1} of ${steps.length}`}</div>
      <h2 id="app-tour-title">{step.title}</h2>
      <p id="app-tour-text">{step.text}</p>
      <div class="actions">
        <button type="button" class="skip" on:click={close}>{$t`Skip`}</button>
        <span class="spacer"></span>
        {#if index > 0}
          <button type="button" on:click={() => catchErrors(() => show(index - 1, -1))}>{$t`Back`}</button>
        {/if}
        <button type="button" class="primary" bind:this={nextEl} on:click={() => catchErrors(next)}>
          {index == steps.length - 1 ? $t`Done` : $t`Next`}
        </button>
      </div>
    </div>
  </div>
{/if}

<svelte:window on:resize={place} />

<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { get } from "svelte/store";
  import { appGlobal } from "../../../logic/app";
  import { finishTour, nextTour, tourRevision, type TourName } from "../../../logic/Tour/tour";
  import { hasProFeature, proEntitlement } from "../../../logic/Billing/ProEntitlement";
  import { apps, history, openApp, selectedApp } from "../../AppsBar/selectedApp";
  import { mailApp } from "../../Mail/MailJackdawApp";
  import { reportsApp } from "../../Reports/ReportsJackdawApp";
  import { catchErrors } from "../../Util/error";
  import { t } from "../../../l10n/l10n";
  import { tourSteps, type TourStep } from "./tourSteps";

  /** Программа загрузилась, отметки о турах расставлены */
  export let ready = false;
  /** Открыто что-то важнее, например окно «Что нового» */
  export let blocked = false;
  export let open = false;

  /** Даём интерфейсу дорисоваться после настройки учётной записи или покупки */
  const kStartDelayMS = 800;
  const kAnchorTimeoutMS = 1000;
  const kMoveMS = 160;
  const kPadding = 6;
  const kGap = 12;
  const kMargin = 12;

  let name: TourName = null;
  let steps: TourStep[] = [];
  let index = 0;
  let step: TourStep = null;
  let visible = false;
  let anchorEl: HTMLElement = null;
  let cardEl: HTMLDivElement;
  let nextEl: HTMLButtonElement;
  let clipPath = "none";
  let ringStyle = "";
  let cardStyle = "";
  let startTimer: ReturnType<typeof setTimeout> = null;
  /** Отменяет незаконченный переход, если тур закрыли или нажали ещё раз */
  let moveID = 0;

  const accounts = appGlobal.emailAccounts;
  let path = window.location.hash.slice(1);
  const unlisten = history.listen(() => path = window.location.hash.slice(1));

  $: ready && !blocked && !open && scheduleStart($tourRevision, $accounts.length, $proEntitlement, $selectedApp?.id, path);

  function available(): TourName | null {
    let appID = get(selectedApp)?.id;
    if (path.startsWith("/setup") || appGlobal.emailAccounts.isEmpty) {
      return null;
    }
    let tour = nextTour(true, hasProFeature("reports"));
    // Pro покупают в настройках, поэтому его тур может начаться и оттуда
    return appID == "mail" || tour == "pro" && appID == "settings" ? tour : null;
  }

  function scheduleStart(..._triggers: unknown[]) {
    clearTimeout(startTimer);
    if (!available()) {
      return;
    }
    startTimer = setTimeout(() => catchErrors(start), kStartDelayMS);
  }

  async function start() {
    name = available();
    if (!name || blocked || open) {
      return;
    }
    steps = tourSteps(name, hasProFeature("reports"));
    step = steps[0];
    index = 0;
    open = true;
    await show(0, 1);
  }

  async function show(target: number, direction: 1 | -1) {
    let id = ++moveID;
    if (visible) {
      visible = false;
      await new Promise(resolve => setTimeout(resolve, kMoveMS));
    }
    for (let i = target; i >= 0 && i < steps.length; i += direction) {
      openStepApp(steps[i]);
      let element = await findAnchor(steps[i]);
      if (id != moveID) {
        return;
      }
      if (element) {
        index = i;
        step = steps[i];
        anchorEl = element;
        anchorEl.scrollIntoView({ block: "nearest", inline: "nearest" });
        await tick();
        place();
        visible = true;
        nextEl?.focus({ preventScroll: true });
        return;
      }
    }
    if (direction == 1) {
      close();
    } else {
      await show(index, 1);
    }
  }

  function openStepApp(target: TourStep) {
    let app = target.app == "reports" ? reportsApp : target.app == "mail" ? mailApp : null;
    if (app && get(selectedApp) != app && apps.contains(app)) {
      openApp(app, {});
    }
  }

  async function findAnchor(target: TourStep): Promise<HTMLElement | null> {
    await tick();
    let deadline = Date.now() + kAnchorTimeoutMS;
    do {
      for (let selector of target.anchors) {
        let element = [...document.querySelectorAll<HTMLElement>(selector)]
          .find(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
        if (element) {
          return element;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    return null;
  }

  function place() {
    if (!open || !anchorEl || !cardEl) {
      return;
    }
    let rect = anchorEl.getBoundingClientRect();
    let width = window.innerWidth;
    let height = window.innerHeight;
    let left = Math.max(rect.left - kPadding, 2);
    let top = Math.max(rect.top - kPadding, 2);
    let right = Math.min(rect.right + kPadding, width - 2);
    let bottom = Math.min(rect.bottom + kPadding, height - 2);
    clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`;
    ringStyle = `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px`;

    let cardWidth = cardEl.offsetWidth;
    let cardHeight = cardEl.offsetHeight;
    let x: number;
    let y: number;
    if (width - right >= cardWidth + kGap + kMargin) {
      [x, y] = [right + kGap, top];
    } else if (left >= cardWidth + kGap + kMargin) {
      [x, y] = [left - kGap - cardWidth, top];
    } else if (height - bottom >= cardHeight + kGap + kMargin) {
      [x, y] = [left, bottom + kGap];
    } else if (top >= cardHeight + kGap + kMargin) {
      [x, y] = [left, top - kGap - cardHeight];
    } else {
      // Подсвечена большая область: карточка внутри неё, у нижнего края
      [x, y] = [left + kGap, bottom - cardHeight - kGap];
    }
    x = Math.min(Math.max(x, kMargin), width - cardWidth - kMargin);
    y = Math.min(Math.max(y, kMargin), height - cardHeight - kMargin);
    cardStyle = `left:${x}px;top:${y}px`;
  }

  async function next() {
    if (index == steps.length - 1) {
      close();
    } else {
      await show(index + 1, 1);
    }
  }

  function close() {
    moveID++;
    let finished = name;
    let wasPro = step?.app == "reports";
    open = false;
    visible = false;
    anchorEl = null;
    finishTour(finished);
    if (wasPro) {
      openApp(mailApp, {});
    }
  }

  function onKeydown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key == "Escape") {
      close();
    } else if (event.key == "ArrowRight") {
      void catchErrors(next);
    } else if (event.key == "ArrowLeft" && index > 0) {
      void catchErrors(() => show(index - 1, -1));
    } else if (event.key == "Tab") {
      // Фокус не уходит под затемнение
      let buttons = [...cardEl.querySelectorAll("button")];
      let current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let following = (current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[following]?.focus();
    } else {
      return;
    }
    event.preventDefault();
  }

  onDestroy(() => {
    clearTimeout(startTimer);
    moveID++;
    unlisten();
  });
</script>

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 11000;
    -webkit-app-region: no-drag;
  }
  .shade {
    position: absolute;
    inset: 0;
    background: rgba(var(--shadow-color), 0.52);
    transition: clip-path 280ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .ring {
    position: absolute;
    box-sizing: border-box;
    border: 2px solid var(--main-bg);
    border-radius: var(--border-radius);
    pointer-events: none;
    opacity: 0;
    transition: opacity 140ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .card {
    position: absolute;
    box-sizing: border-box;
    width: min(300px, calc(100vw - 24px));
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: var(--border-radius);
    background: var(--main-bg);
    color: var(--main-fg);
    box-shadow: 0 14px 40px rgba(var(--shadow-color), 0.24);
    opacity: 0;
    transform: scale(0.96);
    transition: opacity 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .visible .ring {
    opacity: 1;
    transition-duration: 220ms;
  }
  .visible .card {
    opacity: 1;
    transform: scale(1);
    transition-duration: 220ms;
    transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }
  .count {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    opacity: 0.7;
  }
  h2 {
    margin: 4px 0 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.3;
  }
  p {
    margin: 8px 0 0;
    line-height: 1.45;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
  }
  .spacer {
    flex: 1;
  }
  button {
    font: inherit;
    padding: 6px 12px;
    border: 1px solid var(--border);
    border-radius: var(--border-radius);
    background: transparent;
    color: inherit;
    cursor: pointer;
    transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  button:active {
    transform: scale(0.97);
  }
  button:focus-visible {
    outline: 2px solid var(--main-fg);
    outline-offset: 2px;
  }
  button.primary {
    background: var(--main-fg);
    border-color: var(--main-fg);
    color: var(--main-bg);
  }
  button.skip {
    border-color: transparent;
    padding-inline: 0;
    opacity: 0.7;
  }
  @media (prefers-reduced-motion: reduce) {
    .shade, .ring, .card, button {
      transition: none;
    }
  }
</style>
