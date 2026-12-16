/**
 * Рамка с уголками для картинки в цитате ответа. Живёт вне contenteditable,
 * поэтому в HTML письма попадает только новая ширина самой картинки.
 */
const kMinImageWidth = 24;
const kHandleSize = 12;
const kFrameZIndex = 100000;
const kCorners = [
  { x: 0, y: 0, cursor: "nwse-resize" },
  { x: 1, y: 0, cursor: "nesw-resize" },
  { x: 0, y: 1, cursor: "nesw-resize" },
  { x: 1, y: 1, cursor: "nwse-resize" },
];

export class QuoteImageResizer {
  protected image: HTMLImageElement | null = null;
  protected frame: HTMLElement | null = null;
  protected frameId = 0;

  /**
   * @param beforeChange перед первой правкой размера (для отмены)
   * @param afterChange после правки размера (сохранить письмо)
   */
  constructor(
    protected root: HTMLElement,
    protected beforeChange: () => void,
    protected afterChange: () => void,
  ) {
  }

  select(image: HTMLImageElement): void {
    this.hide();
    this.image = image;
    // Выделенную картинку Backspace и Delete убирают целиком
    let range = document.createRange();
    range.selectNode(image);
    let selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);

    let frame = document.createElement("div");
    frame.dataset.quoteImageResize = "frame";
    frame.style.cssText = `position: fixed; pointer-events: none; z-index: ${kFrameZIndex}; outline: 1px dashed #6c6c6c;`;
    for (let corner of kCorners) {
      let handle = document.createElement("div");
      handle.dataset.quoteImageResize = "handle";
      handle.style.cssText = `position: absolute; pointer-events: auto; box-sizing: border-box; touch-action: none;
        width: ${kHandleSize}px; height: ${kHandleSize}px; border-radius: 50%;
        background: #fff; border: 1.5px solid #6c6c6c; cursor: ${corner.cursor};
        left: calc(${corner.x * 100}% - ${kHandleSize / 2}px); top: calc(${corner.y * 100}% - ${kHandleSize / 2}px);`;
      handle.addEventListener("pointerdown", event => this.startDrag(event, handle, corner.x ? 1 : -1));
      frame.append(handle);
    }
    document.body.append(frame);
    this.frame = frame;
    document.addEventListener("pointerdown", this.onOutside, true);
    document.addEventListener("keydown", this.onKey, true);
    this.follow();
  }

  hide(): void {
    cancelAnimationFrame(this.frameId);
    this.frame?.remove();
    this.frame = null;
    this.image = null;
    document.removeEventListener("pointerdown", this.onOutside, true);
    document.removeEventListener("keydown", this.onKey, true);
  }

  /** Рамка следует за картинкой: прокрутка, масштаб, правка текста над ней. */
  protected follow = (): void => {
    let { image, frame } = this;
    if (!image || !frame || !this.root.contains(image)) {
      this.hide();
      return;
    }
    let rect = image.getBoundingClientRect();
    let clip = (this.root.closest(".editor-wrapper") ?? this.root).getBoundingClientRect();
    frame.style.left = `${rect.left}px`;
    frame.style.top = `${rect.top}px`;
    frame.style.width = `${rect.width}px`;
    frame.style.height = `${rect.height}px`;
    frame.style.clipPath = `inset(${Math.max(-kHandleSize, clip.top - rect.top)}px -${kHandleSize}px ${Math.max(-kHandleSize, rect.bottom - clip.bottom)}px -${kHandleSize}px)`;
    this.frameId = requestAnimationFrame(this.follow);
  };

  protected onOutside = (event: Event): void => {
    let target = event.target as Node;
    if (target !== this.image && !this.frame?.contains(target)) {
      this.hide();
    }
  };

  protected onKey = (event: KeyboardEvent): void => {
    if (!["Meta", "Control", "Shift", "Alt"].includes(event.key)) {
      this.hide();
    }
  };

  protected startDrag(event: PointerEvent, handle: HTMLElement, direction: number): void {
    let image = this.image;
    if (!image) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    let startX = event.clientX;
    let startWidth = image.offsetWidth;
    // Масштаб окна письма (zoom) растягивает экранные пиксели
    let scale = image.getBoundingClientRect().width / startWidth || 1;
    let maxWidth = Math.max(startWidth, this.root.clientWidth);
    let changed = false;
    let move = (moveEvent: PointerEvent) => {
      let width = Math.round(startWidth + direction * (moveEvent.clientX - startX) / scale);
      width = Math.min(maxWidth, Math.max(kMinImageWidth, width));
      if (!changed) {
        if (width == startWidth) {
          return;
        }
        changed = true;
        this.beforeChange();
      }
      image.style.width = `${width}px`;
      image.style.height = "auto";
      image.setAttribute("width", String(width));
      image.removeAttribute("height");
    };
    let end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (changed) {
        this.afterChange();
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }
}
