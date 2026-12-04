import type { ArrayColl } from "svelte-collections";
import type { PersonUID } from "../../../logic/Abstract/PersonUID";
import { writable } from "svelte/store";

/** Сколько пикселей надо протащить пилюлю, чтобы это было перетаскивание, а не клик */
const kDragThresholdPx = 4;
const kFieldAttr = "data-recipient-field";
const kPillAttr = "data-recipient-pill";
const kTargetClass = "recipient-drop-target";

function sameAddress(a: PersonUID, b: PersonUID): boolean {
  return !!a?.emailAddress && a.emailAddress.trim().toLowerCase() == b?.emailAddress?.trim().toLowerCase();
}

/**
 * Переносит (или копирует) адресата из одного поля в другое либо меняет его место в том же поле.
 * `toIndex` — позиция вставки в `to` до изменения (null — в конец).
 * Если такой адрес уже есть в целевом поле, второй раз его не добавляем.
 * @returns было ли изменение
 */
export function moveRecipient(person: PersonUID, from: ArrayColl<PersonUID>, to: ArrayColl<PersonUID>,
  toIndex: number | null = null, copy = false): boolean {
  let fromIndex = from.indexOf(person);
  if (fromIndex < 0) {
    return false;
  }
  let length = to.length;
  let index = toIndex == null ? length : Math.max(0, Math.min(toIndex, length));
  if (from == to) {
    if (copy) {
      return false;
    }
    // Вставка сразу до или после себя — место не меняется
    if (index == fromIndex || index == fromIndex + 1) {
      return false;
    }
    from.splice(fromIndex, 1);
    to.splice(index > fromIndex ? index - 1 : index, 0, person);
    return true;
  }
  let existing = to.contents.find(other => sameAddress(other, person));
  if (existing) {
    if (copy) {
      return false;
    }
    from.splice(fromIndex, 1);
    return true;
  }
  if (!copy) {
    from.splice(fromIndex, 1);
  }
  to.splice(index, 0, person);
  return true;
}

export interface PillRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Куда вставить адресата, если бросить в точке (x, y) поля с пилюлями `rects` (в порядке списка) */
export function dropIndexAt(rects: PillRect[], x: number, y: number): number {
  for (let i = 0; i < rects.length; i++) {
    let rect = rects[i];
    if (y < rect.top) {
      return i;
    }
    if (y <= rect.bottom && x < (rect.left + rect.right) / 2) {
      return i;
    }
  }
  return rects.length;
}

export interface RecipientDragField {
  /** Поля одной группы обмениваются адресатами (одно окно письма) */
  group: string;
  persons: ArrayColl<PersonUID>;
  /** Адресат брошен в это поле (например, чтобы оставить поле открытым) */
  onReceive?: () => void;
}

/** Идёт перетаскивание адресата: группа полей. Окно письма показывает скрытые поля как цели. */
export const recipientDragGroup = writable<string | null>(null);

const fields = new WeakMap<HTMLElement, RecipientDragField>();

/** Svelte action: поле адресатов, в которое можно бросать пилюли */
export function recipientDropField(el: HTMLElement, field: RecipientDragField | null) {
  function set(value: RecipientDragField | null) {
    if (value) {
      fields.set(el, value);
      el.setAttribute(kFieldAttr, value.group);
    } else {
      fields.delete(el);
      el.removeAttribute(kFieldAttr);
    }
  }
  set(field);
  return {
    update: set,
    destroy() {
      fields.delete(el);
    },
  };
}

interface DropTarget {
  fieldEl: HTMLElement;
  field: RecipientDragField;
  index: number;
  markerX: number;
  markerTop: number;
  markerBottom: number;
}

/**
 * Начинает отслеживать возможное перетаскивание пилюли адресата.
 * Вызывать из pointerdown на поле. Пока мышь не сдвинулась на несколько пикселей,
 * ничего не происходит, и клик по пилюле работает как раньше.
 */
export function onRecipientPointerDown(event: PointerEvent, fieldEl: HTMLElement) {
  if (event.button != 0 || event.pointerType == "touch") {
    return;
  }
  let target = event.target as HTMLElement;
  let pillEl = target?.closest?.(`[${kPillAttr}]`) as HTMLElement;
  let field = fields.get(fieldEl);
  if (!pillEl || !field || !fieldEl.contains(pillEl)) {
    return;
  }
  let pills = pillsOf(fieldEl);
  let person = field.persons.at(pills.indexOf(pillEl));
  if (!person) {
    return;
  }
  trackDrag(event, fieldEl, field, pillEl, person);
}

function pillsOf(fieldEl: HTMLElement): HTMLElement[] {
  return [...fieldEl.querySelectorAll<HTMLElement>(`[${kPillAttr}]`)]
    .filter(pill => pill.closest(`[${kFieldAttr}]`) == fieldEl);
}

function trackDrag(downEvent: PointerEvent, sourceEl: HTMLElement, source: RecipientDragField,
  pillEl: HTMLElement, person: PersonUID) {
  let startX = downEvent.clientX;
  let startY = downEvent.clientY;
  let dragging = false;
  let copy = downEvent.altKey;
  let ghost: HTMLElement | null = null;
  let marker: HTMLElement | null = null;
  let dropTarget: DropTarget | null = null;
  let offsetX = 0;
  let offsetY = 0;
  let doc = pillEl.ownerDocument;
  let win = doc.defaultView;

  function begin() {
    dragging = true;
    let rect = pillEl.getBoundingClientRect();
    offsetX = startX - rect.left;
    offsetY = startY - rect.top;
    ghost = pillEl.cloneNode(true) as HTMLElement;
    ghost.removeAttribute(kPillAttr);
    ghost.classList.add("recipient-drag-ghost");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    marker = doc.createElement("div");
    marker.className = "recipient-drop-marker";
    doc.body.append(ghost, marker);
    pillEl.classList.add("recipient-dragging");
    doc.documentElement.classList.add("recipient-drag-active");
    win.getSelection()?.removeAllRanges();
    recipientDragGroup.set(source.group);
  }

  function update(x: number, y: number) {
    if (ghost) {
      ghost.style.transform = `translate(${x - offsetX}px, ${y - offsetY}px)`;
    }
    doc.documentElement.classList.toggle("recipient-drag-copy", copy);
    let newTarget = findDropTarget(x, y);
    if (dropTarget?.fieldEl != newTarget?.fieldEl) {
      dropTarget?.fieldEl.classList.remove(kTargetClass);
      newTarget?.fieldEl.classList.add(kTargetClass);
    }
    dropTarget = newTarget;
    if (marker) {
      marker.style.display = dropTarget ? "block" : "none";
      if (dropTarget) {
        marker.style.transform = `translate(${dropTarget.markerX - 1}px, ${dropTarget.markerTop}px)`;
        marker.style.height = (dropTarget.markerBottom - dropTarget.markerTop) + "px";
      }
    }
  }

  function findDropTarget(x: number, y: number): DropTarget | null {
    let under = doc.elementFromPoint(x, y) as HTMLElement;
    let fieldEl = under?.closest?.(`[${kFieldAttr}]`) as HTMLElement;
    let field = fieldEl && fields.get(fieldEl);
    if (!field || field.group != source.group) {
      return null;
    }
    let pills = pillsOf(fieldEl).filter(pill => !pill.classList.contains("recipient-drag-ghost"));
    let rects = pills.map(pill => pill.getBoundingClientRect());
    let index = dropIndexAt(rects, x, y);
    let fieldRect = fieldEl.getBoundingClientRect();
    let markerX: number, markerTop: number, markerBottom: number;
    if (rects[index]) {
      markerX = rects[index].left - 3;
      markerTop = rects[index].top;
      markerBottom = rects[index].bottom;
    } else if (rects.length) {
      let last = rects[rects.length - 1];
      markerX = last.right + 3;
      markerTop = last.top;
      markerBottom = last.bottom;
    } else {
      markerX = fieldRect.left + 8;
      markerTop = fieldRect.top + 6;
      markerBottom = fieldRect.bottom - 6;
    }
    // Свёрнутые («+N») адресаты не видны: бросок в конец видимых — в конец списка
    if (index >= pills.length) {
      index = field.persons.length;
    }
    return { fieldEl, field, index, markerX, markerTop, markerBottom };
  }

  function onMove(event: PointerEvent) {
    copy = event.altKey;
    if (!dragging) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < kDragThresholdPx) {
        return;
      }
      begin();
    }
    event.preventDefault();
    update(event.clientX, event.clientY);
  }

  function onUp(event: PointerEvent) {
    copy = event.altKey;
    let target = dragging ? dropTarget : null;
    let wasDragging = dragging;
    end();
    if (!wasDragging) {
      return;
    }
    suppressNextClick();
    if (!target) {
      return;
    }
    if (moveRecipient(person, source.persons, target.field.persons, target.index, copy)) {
      target.field.onReceive?.();
    }
  }

  function onKey(event: KeyboardEvent) {
    if (event.key == "Escape") {
      if (dragging) {
        event.preventDefault();
        event.stopPropagation();
        suppressNextClick();
      }
      end();
      return;
    }
    if (event.key == "Alt" && dragging) {
      copy = event.type == "keydown";
      doc.documentElement.classList.toggle("recipient-drag-copy", copy);
    }
  }

  function suppressNextClick() {
    let swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
    };
    win.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => win.removeEventListener("click", swallow, { capture: true }), 0);
  }

  function end() {
    win.removeEventListener("pointermove", onMove, true);
    win.removeEventListener("pointerup", onUp, true);
    win.removeEventListener("pointercancel", end, true);
    win.removeEventListener("keydown", onKey, true);
    win.removeEventListener("keyup", onKey, true);
    win.removeEventListener("blur", end);
    if (!dragging) {
      return;
    }
    dragging = false;
    ghost?.remove();
    marker?.remove();
    dropTarget?.fieldEl.classList.remove(kTargetClass);
    dropTarget = null;
    pillEl.classList.remove("recipient-dragging");
    doc.documentElement.classList.remove("recipient-drag-active", "recipient-drag-copy");
    recipientDragGroup.set(null);
  }

  win.addEventListener("pointermove", onMove, true);
  win.addEventListener("pointerup", onUp, true);
  win.addEventListener("pointercancel", end, true);
  win.addEventListener("keydown", onKey, true);
  win.addEventListener("keyup", onKey, true);
  win.addEventListener("blur", end);
}
