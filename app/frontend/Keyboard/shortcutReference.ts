import { gt } from "../../l10n/l10n";

/**
 * Справочник горячих клавиш для окна настроек. Только то, что действительно работает в коде:
 * при добавлении или смене клавиши поправить и здесь (см. docs/systems/keyboard-shortcuts.md).
 * В записи клавиш «Mod» — Cmd в macOS и Ctrl в Windows и Linux; варианты разделены « / ».
 */
export type ShortcutReferenceItem = {
  label: string;
  /** Варианты для всех систем, например ["Mod+R"] */
  keys: string[];
  /** Если в macOS клавиши другие */
  macKeys?: string[];
};

export type ShortcutReferenceSection = {
  title: string;
  items: ShortcutReferenceItem[];
};

export function shortcutReference(): ShortcutReferenceSection[] {
  return [
    {
      title: gt`Everywhere`,
      items: [
        { label: gt`Mail, Calendar, Contacts, Files, Chat, Reports`, keys: ["Mod+1 … Mod+6"] },
        { label: gt`Search`, keys: ["Mod+K", "F3"], macKeys: ["⌘+K", "⌘+F", "F3"] },
        { label: gt`New email`, keys: ["Mod+N"] },
        { label: gt`New event`, keys: ["Mod+Alt+N"] },
        { label: gt`Get new mail`, keys: ["Mod+Shift+M", "F5", "F9"] },
        { label: gt`Settings`, keys: ["Mod+,"] },
        { label: gt`List of keyboard shortcuts`, keys: ["?"] },
        { label: gt`Zoom in, zoom out, actual size`, keys: ["Mod+=", "Mod+-", "Mod+0"] },
        { label: gt`Close a dialog or menu`, keys: ["Esc"] },
      ],
    },
    {
      title: gt`Message list`,
      items: [
        { label: gt`Open selected message`, keys: ["Enter", gt`double-click`] },
        { label: gt`Next or previous message`, keys: ["↓", "↑", "F", "B"] },
        { label: gt`Select all visible messages`, keys: ["Mod+A"] },
        { label: gt`Copy message as a file and as text`, keys: ["Mod+C"] },
        { label: gt`Reply`, keys: ["Mod+R"] },
        { label: gt`Reply all`, keys: ["Mod+Shift+R"] },
        { label: gt`Forward *=> Send this message to somebody else`, keys: ["Mod+L", "Ctrl+F"], macKeys: ["⌘+L", "⌘+J"] },
        { label: gt`Forward as attachment`, keys: ["Mod+Shift+L"] },
        { label: gt`Edit as new`, keys: ["Mod+E"] },
        { label: gt`New message to all`, keys: ["Mod+Shift+N"] },
        { label: gt`Delete`, keys: ["Delete", "Backspace"] },
        { label: gt`Delete permanently`, keys: ["Shift+Delete"] },
        { label: gt`Archive`, keys: ["A"] },
        { label: gt`Toggle read status`, keys: ["M"] },
        { label: gt`Mark as read`, keys: ["Ctrl+Q"] },
        { label: gt`Mark as unread`, keys: ["Mod+U"] },
        { label: gt`Toggle flag`, keys: ["S", "Insert"] },
        { label: gt`Toggle importance`, keys: ["I"] },
        { label: gt`Mark as spam`, keys: ["J"] },
        { label: gt`Mark as not spam`, keys: ["Shift+J"] },
        { label: gt`Note on message`, keys: ["O"] },
      ],
    },
    {
      title: gt`Attachments`,
      items: [
        { label: gt`Open attachment`, keys: ["Enter", gt`double-click`] },
        { label: gt`Copy attachment`, keys: ["Mod+C"] },
        { label: gt`Previous or next image`, keys: ["←", "→"] },
        { label: gt`Zoom`, keys: ["+", "−", "0", "1"] },
        { label: gt`Rotate`, keys: ["R"] },
        { label: gt`Full screen`, keys: ["F"] },
        { label: gt`Save as`, keys: ["Mod+S"] },
        { label: gt`Find in document`, keys: ["Mod+F"] },
        { label: gt`Print`, keys: ["Mod+P"] },
      ],
    },
    {
      title: gt`Writing an email`,
      items: [
        { label: gt`Send`, keys: ["Mod+Enter"] },
        { label: gt`Save draft`, keys: ["Mod+S"] },
        { label: gt`Check names`, keys: ["Alt+K"] },
        { label: gt`Bold, italic, underline`, keys: ["Mod+B", "Mod+I", "Mod+U"] },
        { label: gt`Insert link`, keys: ["Mod+K"] },
        { label: gt`Undo, redo`, keys: ["Mod+Z", "Mod+Y"], macKeys: ["⌘+Z", "⌘+Shift+Z"] },
        { label: gt`Close, asking about the draft`, keys: ["Esc"] },
      ],
    },
    {
      title: gt`Recipients`,
      items: [
        { label: gt`Select the last recipient`, keys: ["Backspace", "←"] },
        { label: gt`Move between recipients`, keys: ["←", "→"] },
        { label: gt`Select all recipients`, keys: ["Mod+A"] },
        { label: gt`Copy recipient as name and address`, keys: ["Mod+C"] },
        { label: gt`Cut recipient`, keys: ["Mod+X"] },
        { label: gt`Paste a list of addresses`, keys: ["Mod+V"] },
        { label: gt`Remove recipient`, keys: ["Delete", "Backspace"] },
        { label: gt`Back to typing`, keys: ["Esc"] },
      ],
    },
    {
      title: gt`Calendar`,
      items: [
        { label: gt`Open selected event`, keys: ["Enter", gt`double-click`] },
        { label: gt`Copy event`, keys: ["Mod+C"] },
        { label: gt`Delete event`, keys: ["Delete", "Backspace"] },
        { label: gt`Clear selection`, keys: ["Esc"] },
        { label: gt`Previous or next day, week or month`, keys: ["←", "→", "Page Up", "Page Down"] },
      ],
    },
    {
      title: gt`Folders`,
      items: [
        { label: gt`Rename folder`, keys: ["F2"] },
        { label: gt`Delete folder`, keys: ["Delete", "Backspace"] },
      ],
    },
    {
      title: gt`Contacts`,
      items: [
        { label: gt`Move through the list`, keys: ["↑", "↓", "Home", "End"] },
        { label: gt`Copy contact as name and address`, keys: ["Mod+C"] },
        { label: gt`Delete contact`, keys: ["Delete", "Backspace"] },
        { label: gt`Select all`, keys: ["Mod+A"] },
      ],
    },
    {
      title: gt`Files`,
      items: [
        { label: gt`Copy file`, keys: ["Mod+C"] },
        { label: gt`Delete file`, keys: ["Delete", "Backspace"] },
      ],
    },
    {
      title: gt`Chat`,
      items: [
        { label: gt`Send`, keys: ["Enter", "Mod+Enter"] },
        { label: gt`New line`, keys: ["Shift+Enter"] },
        { label: gt`Cancel reply`, keys: ["Esc"] },
      ],
    },
  ];
}

/** «Mod» → «⌘» в macOS и «Ctrl» в остальных; клавиши для macOS берём свои, если они заданы */
export function shortcutKeysForPlatform(item: ShortcutReferenceItem, isMac: boolean): string[] {
  if (isMac && item.macKeys) {
    return item.macKeys;
  }
  return item.keys.map(keys => keys.replace(/Mod\+/g, isMac ? "⌘+" : "Ctrl+"));
}

/** Подпись кнопки с клавишей: «Ответить (⌘+R)» */
export function withShortcutHint(label: string, keys: string, isMac: boolean): string {
  return `${label} (${shortcutKeysForPlatform({ label, keys: [keys] }, isMac)[0]})`;
}
