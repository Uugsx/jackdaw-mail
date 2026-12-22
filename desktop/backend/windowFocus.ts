/** Клик старше этого времени уже не повод выводить окно вперёд: за это время пользователь мог уйти в другую программу. */
export const kFocusRequestMaxAgeMS = 700;

/**
 * Окно поднимает клик, но команда идёт из окна в основной процесс через очередь. Пока процесс занят
 * (синхронизация, поиск), она ждёт и без этой проверки срабатывает, когда пользователь уже в другой программе.
 *
 * @param requestedAt Время клика (`Date.now()`). Не задано: явная просьба (клик по уведомлению, ссылка), выполняется всегда
 */
export function shouldRaiseWindow(requestedAt: number | undefined, isFocused: boolean, now = Date.now()): boolean {
  if (typeof requestedAt != "number") {
    return true;
  }
  return !isFocused && now - requestedAt <= kFocusRequestMaxAgeMS;
}
