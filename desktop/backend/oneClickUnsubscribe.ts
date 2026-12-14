import dns from "node:dns";
import https from "node:https";
import net from "node:net";

const kTimeoutMS = 15000;

/** Всё, что не обычный адрес интернета: этот компьютер, локальная сеть, служебные диапазоны */
const internal = new net.BlockList();
for (let [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as [string, number][]) {
  internal.addSubnet(address, prefix, "ipv4");
}
for (let [address, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b:1::", 48], ["2002::", 16], ["fc00::", 7], ["fe80::", 10],
  ["fec0::", 10], ["ff00::", 8],
] as [string, number][]) {
  internal.addSubnet(address, prefix, "ipv6");
}

/** IPv4-адреса в записи IPv6 (`::ffff:…`) BlockList сверяет с правилами IPv4 */
export function isInternalAddress(address: string): boolean {
  let ip = address.replace(/^\[|\]$/g, "");
  let family = net.isIP(ip);
  return !family || internal.check(ip, family == 6 ? "ipv6" : "ipv4");
}

/** Адрес годится для запроса из письма: https, без логина в адресе, не внутреннее имя */
export function checkUnsubscribeURL(link: string): URL {
  let url = new URL(link);
  let host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (url.protocol != "https:" || url.username || url.password) {
    throw new Error("Unsubscribe link must be a plain https address");
  }
  if (net.isIP(host) ? isInternalAddress(host) :
    !host.includes(".") || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) {
    throw new Error("Refusing to send a request to a local or internal address");
  }
  return url;
}

/** Проверка на самом подключении: повторный DNS-ответ не подменит адрес */
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (!error && (!addresses.length || addresses.some(each => isInternalAddress(each.address)))) {
      error = new Error("Refusing to send a request to a local or internal address");
    }
    if (error || options.all) {
      callback(error, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
};

/**
 * RFC 8058: один POST по https. Без cookie, учётных данных и перехода
 * по перенаправлениям.
 */
export async function unsubscribeOneClick(link: string): Promise<void> {
  let url = checkUnsubscribeURL(link);
  let body = "List-Unsubscribe=One-Click";
  await new Promise<void>((resolve, reject) => {
    let request = https.request(url, {
      method: "POST",
      agent: false,
      lookup: publicLookup,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Jackdaw-Mail",
      },
      signal: AbortSignal.timeout(kTimeoutMS),
    }, response => {
      response.destroy();
      if (response.statusCode >= 200 && response.statusCode < 300) {
        resolve();
      } else {
        reject(new Error(`${url.hostname}: HTTP ${response.statusCode}`));
      }
    });
    request.on("error", reject);
    request.end(body);
  });
}
