import { gt } from "../../../l10n/l10n";
import type { TourName } from "../../../logic/Tour/tour";

export type TourStep = {
  title: string;
  text: string;
  /** По порядку: берётся первый видимый элемент. Нет ни одного: шаг пропускается */
  anchors: string[];
  /** Раздел, который нужно открыть перед шагом */
  app?: "mail" | "reports";
};

const kReportsButton = ".app-bar .app-button.reports";

export function tourSteps(name: TourName, hasPro: boolean): TourStep[] {
  if (name == "pro") {
    return [
      { title: gt`Pro is on`, text: gt`Reports show how fast your mail is answered. You can export them to HTML.`, anchors: [kReportsButton], app: "reports" },
      { title: gt`Live response control`, text: gt`See which letters are waiting and which are overdue.`, anchors: [".live-control-launch"], app: "reports" },
      { title: gt`Working calendar`, text: gt`Set your working hours. Nights and weekends do not count.`, anchors: [".working-hours-block"], app: "reports" },
      { title: gt`Response reminders`, text: gt`Get a notification before a reply is late.`, anchors: [".live-control-launch", kReportsButton], app: "reports" },
      { title: gt`Accounts and signatures`, text: gt`Add more mail accounts and set up HTML signatures.`, anchors: [".app-bar .app-button.settings"], app: "mail" },
    ];
  }
  let steps: TourStep[] = [
    { title: gt`Everything in one window`, text: gt`People, mail, calendar, files and settings. Switch here.`, anchors: [".app-bar"], app: "mail" },
    { title: gt`Write a message`, text: gt`Start a new letter. The draft is saved while you type.`, anchors: [".classic-ribbon .new-action", ".mail-main .menu-button", ".compose-button", ".compose-toolbar", "#mail-folders-pane .create", ".mail-main .create"], app: "mail" },
    { title: gt`Your folders`, text: gt`Your own and shared mailboxes live here.`, anchors: ["#mail-folders-pane"], app: "mail" },
    { title: gt`Your mail`, text: gt`Pick a letter to read it on the right.`, anchors: [".message-list-pane"], app: "mail" },
    { title: gt`Answer from here`, text: gt`Reply, reply to everyone or forward.`, anchors: [".classic-ribbon .group:has(> .reply-action)", ".message-display-pane .buttons", ".message-display-pane"], app: "mail" },
  ];
  if (!hasPro) {
    steps.push({ title: gt`Jackdaw Pro`, text: gt`Reports and response control come with Pro. The free plan includes one mail account.`, anchors: [kReportsButton] });
  }
  return steps;
}
