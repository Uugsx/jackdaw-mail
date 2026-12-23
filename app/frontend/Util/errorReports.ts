/** Адрес приёмника отчётов об ошибках (Sentry DSN). Пусто: отчёты никуда не отправляются.
 * Указывать только домен, которым мы владеем: прежний `errorlog.jackdaw.app`
 * не существует, и отчёты мог бы получать тот, кто его заведёт. */
export const kErrorReportDSN = "";

const kHourMS = 60 * 60 * 1000;
export const kMaxReportsPerHour = 10;

/** Ограничивает частоту отчётов: одна и та же ошибка не чаще раза в час,
 * всего не больше `kMaxReportsPerHour` в час. Иначе ошибка, которая повторяется
 * при каждой проверке почты, забрасывает сервер запросами. */
export class ErrorReportLimiter {
  /** Ошибка -> когда отчёт отправлен */
  protected readonly sent = new Map<string, number>();

  shouldSend(errorKey: string, now = Date.now()): boolean {
    for (let [key, time] of this.sent) {
      if (now - time >= kHourMS) {
        this.sent.delete(key);
      }
    }
    if (this.sent.has(errorKey) || this.sent.size >= kMaxReportsPerHour) {
      return false;
    }
    this.sent.set(errorKey, now);
    return true;
  }
}
