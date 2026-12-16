/**
 * Отмена и повтор (Cmd+Z, Cmd+Shift+Z) для цитаты: правки там вносятся скриптом,
 * поэтому в историю браузера они не попадают.
 */
type Snapshot = {
  content: DocumentFragment;
  anchor: number[] | null;
  focus: number[] | null;
};

const kMaxSteps = 100;
/** Подряд идущие нажатия этих видов отменяются одним шагом. */
const kGroupedKinds = new Set(["insertText", "deleteContentBackward", "deleteContentForward"]);

function pathOf(root: Node, node: Node | null, offset: number): number[] | null {
  if (!node || !root.contains(node)) {
    return null;
  }
  let path = [offset];
  for (let current = node; current !== root; current = current.parentNode!) {
    path.unshift(Array.prototype.indexOf.call(current.parentNode!.childNodes, current));
  }
  return path;
}

function resolve(root: Node, path: number[]): [Node, number] {
  let node = root;
  for (let index of path.slice(0, -1)) {
    node = node.childNodes[index];
  }
  return [node, path[path.length - 1]];
}

export class QuoteHistory {
  protected undoStack: Snapshot[] = [];
  protected redoStack: Snapshot[] = [];
  protected pending: Snapshot | null = null;
  protected pendingKind = "";
  protected lastKind = "";
  protected lastCaret = "";

  constructor(protected root: HTMLElement) {
  }

  protected snapshot(): Snapshot {
    let content = document.createDocumentFragment();
    for (let child of this.root.childNodes) {
      content.append(child.cloneNode(true));
    }
    let selection = document.getSelection();
    return {
      content,
      anchor: pathOf(this.root, selection?.anchorNode ?? null, selection?.anchorOffset ?? 0),
      focus: pathOf(this.root, selection?.focusNode ?? null, selection?.focusOffset ?? 0),
    };
  }

  protected caretKey(): string {
    let selection = document.getSelection();
    return JSON.stringify([
      pathOf(this.root, selection?.anchorNode ?? null, selection?.anchorOffset ?? 0),
      pathOf(this.root, selection?.focusNode ?? null, selection?.focusOffset ?? 0),
    ]);
  }

  /** Вызывать перед правкой. */
  before(kind: string): void {
    let grouped = kGroupedKinds.has(kind) && kind == this.lastKind && this.caretKey() == this.lastCaret;
    this.pending = grouped ? null : this.snapshot();
    this.pendingKind = kind;
  }

  /** Вызывать после правки (событие input). */
  after(): void {
    if (this.pending) {
      this.undoStack.push(this.pending);
      if (this.undoStack.length > kMaxSteps) {
        this.undoStack.shift();
      }
      this.pending = null;
    }
    this.redoStack = [];
    this.lastKind = this.pendingKind;
    this.pendingKind = "";
    this.lastCaret = this.caretKey();
  }

  reset(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.lastKind = "";
  }

  undo(): boolean {
    return this.move(this.undoStack, this.redoStack);
  }

  redo(): boolean {
    return this.move(this.redoStack, this.undoStack);
  }

  protected move(from: Snapshot[], to: Snapshot[]): boolean {
    let target = from.pop();
    if (!target) {
      return false;
    }
    to.push(this.snapshot());
    this.root.replaceChildren(target.content.cloneNode(true));
    if (target.anchor && target.focus) {
      document.getSelection()?.setBaseAndExtent(...resolve(this.root, target.anchor), ...resolve(this.root, target.focus));
    }
    this.pending = null;
    this.lastKind = "";
    return true;
  }
}
