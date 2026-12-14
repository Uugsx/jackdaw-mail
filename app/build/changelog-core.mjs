/** Версии и группировка списка изменений: общие для программы и CI, без Node */

export function compareVersions(a, b) {
  let left = a.split(".").map(Number);
  let right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    let diff = (left[i] || 0) - (right[i] || 0);
    if (diff) {
      return diff;
    }
  }
  return 0;
}

/**
 * @param entries записи из changes.json
 * @param tagged выпущенные теги: [{ version, ids }]
 * @param current версия для записей, которых нет ни в одном теге; null — оставить без версии
 */
export function assignVersions(entries, tagged, current) {
  let sorted = [...tagged].sort((a, b) => compareVersions(a.version, b.version));
  return entries.map(entry => {
    if (entry.version) {
      return entry;
    }
    let version = sorted.find(tag => tag.ids.includes(entry.id))?.version ?? current;
    return version ? { ...entry, version } : entry;
  });
}

/** Записи одной версии вместе, новые версии сверху */
export function groupByVersion(entries) {
  let groups = new Map();
  for (let entry of entries) {
    let group = groups.get(entry.version);
    if (!group) {
      groups.set(entry.version, group = { version: entry.version, date: entry.date, ru: [], en: [] });
    }
    group.date = entry.date > group.date ? entry.date : group.date;
    group.ru.push(...entry.ru);
    group.en.push(...entry.en);
  }
  return [...groups.values()].sort((a, b) => compareVersions(b.version, a.version));
}
