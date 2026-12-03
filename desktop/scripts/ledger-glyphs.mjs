/**
 * Значки «Журнала», нарисованные с нуля: сплошные «штемпельные» силуэты на сетке 24×24,
 * только прямые линии и фаски; детали — вырезы (fill-rule: evenodd). Имя — класс lucide-<имя>,
 * по которому значок подменяется. Значки без записи здесь рисуются запасным ломаным контуром.
 */
const oct = (a, b, c, d, k = 5.5) => `M${a + k} ${b}H${c - k}L${c} ${b + k}V${d - k}L${c - k} ${d}H${a + k}L${a} ${d - k}V${b + k}Z`;
const octRing = `${oct(3, 3, 21, 21, 5)} M9 7H15L17 9V15L15 17H9L7 15V9Z`;
const shield = "M12 2.5L20 5.5V12C20 17 16.5 20 12 21.5C7.5 20 4 17 4 12V5.5Z";
const octDisc = oct(2.5, 2.5, 21.5, 21.5, 5.5);

const glyphs = {
  "folder folder-dot folder-cog folder-sync folder-plus folder-input folder-closed": "M3 5H10L12 7.5H21V19H3Z M4.2 10H19.8V11H4.2Z",
  "folder-open": "M3 5H10L12 7.5H19V10H7.5L3 19Z M8.6 11.8H22L18.4 19H4Z",
  "inbox": "M3 13L6 4H18L21 13V20H3Z M8 7H16V8.6H8Z M3.8 13H8L9.3 15.5H14.7L16 13H20.2V14.4H3.8Z",
  "mail mail-plus mail-check mails": "M3 5H21V19H3Z M3.9 6.6L12 13.2L20.1 6.6V8.7L12 15.3L3.9 8.7Z",
  "mail-open": "M3 10L12 3L21 10V20H3Z M3.9 11L12 17.3L20.1 11V13L12 19.3L3.9 13Z",
  "send": "M21.5 2.5L2.5 10.5L10.3 13.7L13.5 21.5Z M10.9 12.6L17.5 6.5L11.4 13.1Z",
  "trash-2 trash delete": "M9 3H15V5H21V7H3V5H9Z M5 9H19L18 21H6Z M9 11.5H10.5V18.5H9Z M13.5 11.5H15V18.5H13.5Z",
  "archive": "M3 4H21V9H3Z M4.5 10.5H19.5V20H4.5Z M9.5 13H14.5V14.5H9.5Z",
  "star": "M12 2.5L14.8 9L21.8 9.4L16.4 13.9L18.2 20.8L12 17L5.8 20.8L7.6 13.9L2.2 9.4L9.2 9Z",
  "flag flag-off": "M4.5 3H6.5V21H4.5Z M6.5 4H20L16.5 8.5L20 13H6.5Z",
  "pencil square-pen pen-line notebook-pen": "M16.5 3L21 7.5L8.5 20H3V14.5Z M14.4 6.2L17.8 9.6L17 10.4L13.6 7Z",
  "user user-round circle-user-round square-user-round contact-round": "M8 3H16V11H8Z M4 14H20V21H4Z",
  "settings settings-2": "M10 2.5H14L15 5L17.5 4L20 6.5L19 9L21.5 10V14L19 15L20 17.5L17.5 20L15 19L14 21.5H10L9 19L6.5 20L4 17.5L5 15L2.5 14V10L5 9L4 6.5L6.5 4L9 5Z M9.5 9.5H14.5V14.5H9.5Z",
  "lock lock-keyhole": "M5 11H19V21H5Z M8 3H16V11H14V5H10V11H8Z M11 14H13V17.5H11Z",
  "calendar calendar-days calendar-plus calendar-check calendar-clock calendar-range calendar-1": "M3 5H21V21H3Z M4.6 10.4H19.4V19.4H4.6Z M6.5 2H8.5V6H6.5Z M15.5 2H17.5V6H15.5Z",
  "clock clock-3 clock-8 history alarm-clock": `${octDisc} M11 6.5H13V12.2L16.5 14.2L15.5 15.9L11 13.2Z`,
  "info": `${octDisc} M11 6.8H13V8.8H11Z M11 11H13V17H11Z`,
  "circle-alert triangle-alert octagon-x": `${octDisc} M11 6.5H13V13.5H11Z M11 15.5H13V17.5H11Z`,
  "circle": octRing,
  "eye": "M1.5 12L7 6H17L22.5 12L17 18H7Z M10 9.5H14V14.5H10Z",
  "search zoom-in zoom-out": "M7 3H12L15.5 6.5V11.5L12 15H7L3.5 11.5V6.5Z M8 5H11L13.5 7.5V10.5L11 13H8L5.5 10.5V7.5Z M14 14L16 12L21.5 17.5L19.5 19.5Z",
  "home house": "M12 2.5L22 11H19V21H5V11H2Z M10 14H14V21H10Z",
  "file-text file file-plus file-lock files": "M5 2H15L20 7V22H5Z M8 12H17V13.4H8Z M8 15.5H17V16.9H8Z M8 8.5H12V9.9H8Z",
  "tag tags": "M3 3H12L21 12L12 21L3 12Z M7 6H9V8H7Z",
  "bell bell-ring bell-off": "M12 2.5L17.5 6V12L20 17.5H4L6.5 12V6Z M9.5 19H14.5V21H9.5Z",
  "shield shield-question-mark shield-question": shield,
  "shield-x shield-off": `${shield} M9 8.5L12 11.5L15 8.5L16 9.5L13 12.5L16 15.5L15 16.5L12 13.5L9 16.5L8 15.5L11 12.5L8 9.5Z`,
  "shield-alert": `${shield} M11 7.5H13V13H11Z M11 14.5H13V16.5H11Z`,
  "shield-check": `${shield} M7.8 12L9 10.8L11 12.8L15 8.6L16.2 9.8L11 15.2Z`,
  "video": "M2.5 6H15V18H2.5Z M17 10L22 7V17L17 14Z",
  "phone phone-call": "M5 3H9L11 8L8.5 10C9.5 12.5 11.5 14.5 14 15.5L16 13L21 15V19L19 21C10 21 3 14 3 5Z",
  "globe": `${octDisc} M11.2 4H12.8V20H11.2Z`,
  "reply": "M10 4L2.5 11L10 18V13.5C15 13.5 18.5 15 21 20C21 13 17 8.5 10 8.5Z",
  "forward": "M14 4L21.5 11L14 18V13.5C9 13.5 5.5 15 3 20C3 13 7 8.5 14 8.5Z",
  "save": "M3 3H18L21 6V21H3Z M7.5 4.5H15.5V8.5H7.5Z M7 13H17V19.5H7Z",
  "copy": "M8 8H21V21H8Z M9.6 9.6H19.4V19.4H9.6Z M3 3H16V6H6V16H3Z",
  "message-square message-square-text message-circle message-square-share": "M3 3H21V17H13L8 21V17H3Z M7 7.5H17V9H7Z M7 11H14V12.5H7Z",
  "image image-plus": "M3 4H21V20H3Z M5 6H19V18H5Z M7 15L10.5 10.5L13 13.5L15 11L17.5 15Z",
  "building-2 briefcase": "M3 8H21V21H3Z M9 3H15V8H9Z M7 11H9V13H7Z M11 11H13V13H11Z M15 11H17V13H15Z",
  "bookmark pin pin-off": "M6 2H18V22L12 17L6 22Z",
};

export const ledgerGlyphs = new Map();
for (const [names, d] of Object.entries(glyphs)) {
  for (const name of names.split(" ")) ledgerGlyphs.set(name, d);
}
