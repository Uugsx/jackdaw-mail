/**
 * Контейнер OLE (Compound File): внутри него лежат старые форматы Microsoft Office
 * (.xls, .doc) и письма Outlook (.msg).
 */

const kFreeSector = 0xFFFFFFFF;
const kEndOfChain = 0xFFFFFFFE;
const kSignature = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
/** Защита от зацикленной цепочки секторов в повреждённом файле */
const kMaxChainLength = 1 << 20;

export interface CompoundEntry {
  name: string;
  /** 1: папка, 2: поток, 5: корень */
  type: number;
  start: number;
  size: number;
  left: number;
  right: number;
  child: number;
}

export interface CompoundFile {
  /** Все записи каталога подряд; первая: корень */
  entries: CompoundEntry[];
  /** Содержимое папки: только её собственные потоки и папки */
  children(parent: CompoundEntry): CompoundEntry[];
  read(entry: CompoundEntry): Uint8Array;
}

export function isCompoundFile(bytes: Uint8Array): boolean {
  return bytes.length >= 512 && kSignature.every((byte, i) => bytes[i] == byte);
}

/** Содержимое потока с одним из имён `names`, или null */
export function readCompoundStream(bytes: Uint8Array, names: string[]): Uint8Array | null {
  let file = openCompoundFile(bytes);
  let entry = names.map(wanted => file?.entries.find(e => e.type == 2 && e.name.toLowerCase() == wanted.toLowerCase()))
    .find(Boolean);
  return entry ? file.read(entry) : null;
}

/** Каталог контейнера, или null, если это не Compound File */
export function openCompoundFile(bytes: Uint8Array): CompoundFile | null {
  if (!isCompoundFile(bytes)) {
    return null;
  }
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sectorSize = 1 << view.getUint16(0x1E, true);
  let miniSectorSize = 1 << view.getUint16(0x20, true);
  let firstDirSector = view.getUint32(0x30, true);
  let miniStreamCutoff = view.getUint32(0x38, true);
  let firstMiniFATSector = view.getUint32(0x3C, true);
  let firstDIFATSector = view.getUint32(0x44, true);
  let difatSectorCount = view.getUint32(0x48, true);
  if (sectorSize < 128 || sectorSize > 65536) {
    return null;
  }
  let sectorOffset = (sector: number) => (sector + 1) * sectorSize;
  let readSector = (sector: number) => {
    let start = sectorOffset(sector);
    return start + sectorSize <= bytes.length ? bytes.subarray(start, start + sectorSize) : null;
  };

  // Сектора FAT: первые 109: в заголовке, остальные: в цепочке DIFAT
  let fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    let sector = view.getUint32(0x4C + i * 4, true);
    if (sector != kFreeSector) {
      fatSectors.push(sector);
    }
  }
  let difat = firstDIFATSector;
  for (let i = 0; i < difatSectorCount && difat < kEndOfChain; i++) {
    let data = readSector(difat);
    if (!data) {
      break;
    }
    let dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let perSector = sectorSize / 4 - 1;
    for (let j = 0; j < perSector; j++) {
      let sector = dv.getUint32(j * 4, true);
      if (sector != kFreeSector) {
        fatSectors.push(sector);
      }
    }
    difat = dv.getUint32(perSector * 4, true);
  }
  let fat = readUint32Table(fatSectors.map(readSector));

  let chain = (start: number, table: Uint32Array): number[] => {
    let result: number[] = [];
    for (let sector = start; sector < kEndOfChain && sector < table.length; sector = table[sector]) {
      result.push(sector);
      if (result.length > Math.min(kMaxChainLength, table.length)) {
        break;
      }
    }
    return result;
  };
  let readChain = (start: number, size?: number): Uint8Array => {
    let parts = chain(start, fat).map(readSector).filter(Boolean) as Uint8Array[];
    let data = concat(parts);
    return size === undefined ? data : data.subarray(0, Math.min(size, data.length));
  };

  // Каталог: записи по 128 байт
  let directory = readChain(firstDirSector);
  let entries: CompoundEntry[] = [];
  let dirView = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    let nameLength = Math.min(dirView.getUint16(offset + 64, true), 64);
    let name = new TextDecoder("utf-16le").decode(directory.subarray(offset, offset + Math.max(nameLength - 2, 0)));
    entries.push({
      name,
      type: directory[offset + 66],
      start: dirView.getUint32(offset + 116, true),
      size: dirView.getUint32(offset + 120, true),
      left: dirView.getUint32(offset + 68, true),
      right: dirView.getUint32(offset + 72, true),
      child: dirView.getUint32(offset + 76, true),
    });
  }
  let root = entries[0];
  if (!root) {
    return null;
  }

  // Маленькие потоки лежат в мини-потоке корня, по мини-секторам
  let miniStream: Uint8Array;
  let miniFAT: Uint32Array;
  let read = (entry: CompoundEntry): Uint8Array => {
    if (entry.size >= miniStreamCutoff) {
      return readChain(entry.start, entry.size);
    }
    miniStream ??= readChain(root.start, root.size);
    miniFAT ??= readUint32Table(chain(firstMiniFATSector, fat).map(readSector));
    let parts = chain(entry.start, miniFAT).map(sector =>
      miniStream.subarray(sector * miniSectorSize, (sector + 1) * miniSectorSize));
    return concat(parts).subarray(0, entry.size);
  };

  // Содержимое папки: двоичное дерево; повторный заход означает повреждённый файл
  let children = (parent: CompoundEntry): CompoundEntry[] => {
    let found: CompoundEntry[] = [];
    let seen = new Set<number>();
    let todo = [parent.child];
    while (todo.length) {
      let index = todo.pop();
      let entry = entries[index];
      if (!entry || seen.has(index)) {
        continue;
      }
      seen.add(index);
      found.push(entry);
      todo.push(entry.left, entry.right);
    }
    return found;
  };
  return { entries, children, read };
}

function readUint32Table(sectors: (Uint8Array | null)[]): Uint32Array {
  let data = concat(sectors.filter(Boolean) as Uint8Array[]);
  let table = new Uint32Array(Math.floor(data.length / 4));
  let view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < table.length; i++) {
    table[i] = view.getUint32(i * 4, true);
  }
  return table;
}

function concat(parts: Uint8Array[]): Uint8Array {
  let length = parts.reduce((sum, part) => sum + part.length, 0);
  let result = new Uint8Array(length);
  let offset = 0;
  for (let part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
