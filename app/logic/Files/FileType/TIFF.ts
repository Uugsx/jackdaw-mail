const kMaxPages = 10000;

/** Число страниц TIFF (многостраничные сканы и факсы); 1, если файл не читается */
export function tiffPageCount(bytes: Uint8Array): number {
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    let littleEndian = view.getUint16(0) == 0x4949;
    if (view.getUint16(2, littleEndian) != 42) {
      return 1;
    }
    let seen = new Set<number>();
    let offset = view.getUint32(4, littleEndian);
    while (offset && !seen.has(offset) && seen.size < kMaxPages) {
      seen.add(offset);
      offset = view.getUint32(offset + 2 + view.getUint16(offset, littleEndian) * 12, littleEndian);
    }
    return Math.max(1, seen.size);
  } catch {
    return 1;
  }
}
