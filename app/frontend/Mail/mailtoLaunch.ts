import { SpecialFolder, type Folder } from "../../logic/Mail/Folder";
import { sleep } from "../../logic/util/util";

/** Сколько ждать папки учётки, когда программу запустили ссылкой mailto: */
const kSentFolderWaitSec = 15;
const kSentFolderPollSec = 0.1;

/** Письмо по ссылке mailto: создаётся в папке «Отправленные» (`newEMailFrom()`).
 * Когда программу запускают ссылкой или окно создаётся заново, папки учётки
 * ещё не прочитаны, и `newEMailFrom()` падает — окно письма не открывается.
 * Ждём папку; по истечении срока продолжаем как есть.
 * @returns true, если папка появилась */
export async function waitForSentFolder(
  account: { findSpecialFolder(specialFolder: SpecialFolder): Folder | null },
  maxWaitSec = kSentFolderWaitSec,
  pollSec = kSentFolderPollSec,
): Promise<boolean> {
  let deadline = Date.now() + maxWaitSec * 1000;
  while (!account.findSpecialFolder(SpecialFolder.Sent)) {
    if (Date.now() >= deadline) {
      return false;
    }
    await sleep(pollSec);
  }
  return true;
}

/** Одна ссылка от системы — одно окно письма.
 * Значение из backend (`startupArgs`) остаётся в рендерере, пока не придёт
 * уведомление о сбросе, а реактивный блок может перезапуститься раньше
 * (например, при изменении списка учёток). Без защиты то же письмо открылось бы снова. */
export class LaunchArgGuard {
  protected current: string | null = null;

  /** @returns true, если значение новое и его надо обработать */
  take(value: string): boolean {
    if (value === this.current) {
      return false;
    }
    this.current = value;
    return true;
  }

  /** Backend сбросил значение: та же ссылка снова может прийти от пользователя */
  reset(): void {
    this.current = null;
  }
}
