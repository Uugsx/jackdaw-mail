import { mergeAttributes, Node } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";

/** Узлы, которые видны в подписи, хотя текста в них нет. */
const kVisibleNodeTypes = new Set(["image", "imageResize"]);

/** В подписи не осталось ни текста, ни картинок: только пустые абзацы, ячейки таблицы, линии. */
export function isFooterVisuallyEmpty(footer: PMNode): boolean {
  let hasContent = footer.textContent.trim() != "";
  footer.descendants(node => {
    if (kVisibleNodeTypes.has(node.type.name)) {
      hasContent = true;
    }
    return !hasContent;
  });
  return !hasContent;
}

/**
 * Если курсор (или выделение) внутри пустой подписи, возвращает её границы.
 * Без этого Backspace/Delete оставляли пустую рамку таблицы и линии: подпись «не удалялась».
 */
export function emptyFooterRangeAtSelection(state: EditorState): { from: number, to: number } | null {
  let { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    let node = $from.node(depth);
    if (node.type.name == "footer") {
      return isFooterVisuallyEmpty(node)
        ? { from: $from.before(depth), to: $from.after(depth) }
        : null;
    }
  }
  return null;
}

export interface FooterOptions {
  HTMLAttributes: Record<string, any>,
}

/** `<footer>` Node — used for mail signatures (`class="signature"`). */
export const Footer = Node.create<FooterOptions>({
  name: 'footer',

  group: 'block',

  content: 'block+',

  addOptions() {
    return {
      HTMLAttributes: {},
    }
  },

  addAttributes() {
    return {
      class: {
        default: null,
        parseHTML: (element) => element.getAttribute('class'),
        renderHTML: (attributes) => {
          if (!attributes.class) {
            return {};
          }
          return { class: attributes.class };
        },
      },
    };
  },

  addKeyboardShortcuts() {
    let removeEmptyFooter = () => {
      let range = emptyFooterRangeAtSelection(this.editor.state);
      if (!range) {
        return false;
      }
      return this.editor.commands.deleteRange(range);
    };
    return {
      Backspace: removeEmptyFooter,
      Delete: removeEmptyFooter,
      "Mod-Backspace": removeEmptyFooter,
      "Mod-Delete": removeEmptyFooter,
    };
  },

  parseHTML() {
    return [
      { tag: 'footer', }
    ]
  },


  renderHTML({HTMLAttributes}) {
    return ['footer', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0]
  },
});