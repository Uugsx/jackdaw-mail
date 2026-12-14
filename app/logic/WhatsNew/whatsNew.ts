import changes from "./changes.json";
import { compareVersions, groupByVersion } from "../../build/changelog-core.mjs";

export type Release = {
  /** Нет только в локальной сборке: номер назначает CI */
  version?: string;
  date: string;
  ru: string[];
  en: string[];
};

const kSeenVersionKey = "whatsNew.version";

/** Выпуски 0.10.N; локальные сборки (-dev) окно не показывают */
function isReleaseVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(version);
}

export function updateHistory(entries: any[] = changes): Release[] {
  let pending = entries.filter(entry => !entry.version);
  return [...pending, ...groupByVersion(entries.filter(entry => entry.version))];
}

/**
 * Что показать после обновления.
 * @param seen последняя версия, для которой окно уже учтено; null — метки ещё нет
 * @param existingUser есть настроенные аккаунты: без метки это обновление, а не чистая установка
 */
export function releasesToShow(seen: string | null, current: string, existingUser: boolean,
    entries: any[] = changes): Release[] {
  if (!isReleaseVersion(current)) {
    return [];
  }
  let released = updateHistory(entries).filter(release => release.version &&
    compareVersions(release.version, current) <= 0);
  if (seen && isReleaseVersion(seen)) {
    return released.filter(release => compareVersions(release.version, seen) > 0);
  }
  return existingUser ? released.filter(release => release.version == current) : [];
}

/** Возвращает новые для пользователя выпуски и запоминает текущую версию, чтобы показать их один раз */
export function takeReleasesAfterUpdate(current: string, existingUser: boolean): Release[] {
  let seen = localStorage.getItem(kSeenVersionKey);
  let releases = releasesToShow(seen, current, existingUser);
  // После отката на старую версию метка не уменьшается, иначе окно покажется повторно
  if (isReleaseVersion(current) && (!seen || !isReleaseVersion(seen) || compareVersions(current, seen) > 0)) {
    localStorage.setItem(kSeenVersionKey, current);
  }
  return releases;
}
