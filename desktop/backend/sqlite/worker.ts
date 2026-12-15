/**
 * Точка входа Electron utilityProcess: здесь живут все соединения SQLite.
 * Медленный запрос блокирует только этот процесс, а не главный процесс
 * с сетью OWA, JPC, меню и окнами.
 */
import v8 from "node:v8";
import vm from "node:vm";
import { SQLiteServer } from "./SQLiteServer";
import { openSQLiteEngine } from "./openEngine";
import { serializeError, type SQLiteRequest, type SQLiteResponse } from "./protocol";

const parentPort = process.parentPort;

const server = new SQLiteServer(openSQLiteEngine);

/** Выборка, после которой стоит вернуть память системе (строк) */
const kBigResultRows = 500;
/** Тишина после крупной выборки, после которой запускаем сборку мусора */
const kIdleGCDelayMs = 4000;
let idleGCTimer: ReturnType<typeof setTimeout> | null = null;
let collectGarbage: (() => void) | null = null;

/** Крупная выборка (папка на десятки тысяч писем) раздувает кучу этого процесса
 * на сотни МБ, и без явной сборки она держится до следующей большой нагрузки. */
function scheduleIdleGC(response: SQLiteResponse): void {
  let result = (response as { result?: unknown }).result;
  if (!Array.isArray(result) || result.length < kBigResultRows) {
    return;
  }
  if (idleGCTimer) {
    clearTimeout(idleGCTimer);
  }
  idleGCTimer = setTimeout(() => {
    idleGCTimer = null;
    try {
      if (!collectGarbage) {
        v8.setFlagsFromString("--expose-gc");
        collectGarbage = vm.runInNewContext("gc") as () => void;
      }
      collectGarbage();
    } catch {
      // Сборка мусора не обязательна
    }
  }, kIdleGCDelayMs);
  idleGCTimer.unref?.();
}

function reply(response: SQLiteResponse): void {
  try {
    parentPort.postMessage(response);
  } catch (ex) {
    // Результат не сериализуется: без ответа вызов в главном процессе висел бы вечно
    parentPort.postMessage({ requestID: response.requestID, error: serializeError(ex) });
  }
}

parentPort.on("message", (event: { data: SQLiteRequest }) => {
  void server.handle(event.data).then(response => {
    reply(response);
    scheduleIdleGC(response);
  });
});

// Корректно закрываем базы (контрольная точка WAL), когда главный процесс
// завершает нас штатно.
process.on("exit", () => server.closeAll());
