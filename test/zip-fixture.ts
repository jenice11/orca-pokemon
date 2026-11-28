import { crc32 } from '../panel/zip.ts';

export interface FixtureEntry {
  name: string;
  data: Uint8Array;
  method?: 0 | 8;
  declaredSize?: number;
  crc?: number;
  flags?: number;
}

async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out: Uint8Array<ArrayBuffer> = new Uint8Array(parts.reduce((sum: number, part: Uint8Array): number => sum + part.length, 0));
  let offset: number = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function header(size: number, write: (view: DataView) => void): Uint8Array<ArrayBuffer> {
  const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(size);
  write(new DataView(bytes.buffer));
  return bytes;
}

// A small zip writer so tests can build odd archives; stored by default, deflate with method 8.
export async function makeZip(entries: FixtureEntry[]): Promise<Uint8Array<ArrayBuffer>> {
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset: number = 0;
  for (const entry of entries) {
    const name: Uint8Array = new TextEncoder().encode(entry.name);
    const raw: Uint8Array<ArrayBuffer> = new Uint8Array(entry.data);
    const method: number = entry.method ?? 0;
    const packed: Uint8Array<ArrayBuffer> = method === 8 ? await deflate(raw) : raw;
    const crc: number = entry.crc ?? crc32(raw);
    const size: number = entry.declaredSize ?? raw.length;
    const local: Uint8Array<ArrayBuffer> = header(30, (view: DataView): void => {
      view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint16(6, 0x0800, true); view.setUint16(8, method, true);
      view.setUint32(14, crc, true); view.setUint32(18, packed.length, true); view.setUint32(22, size, true); view.setUint16(26, name.length, true);
    });
    const central: Uint8Array<ArrayBuffer> = header(46, (view: DataView): void => {
      view.setUint32(0, 0x02014b50, true); view.setUint16(4, 20, true); view.setUint16(6, 20, true); view.setUint16(8, 0x0800 | (entry.flags ?? 0), true); view.setUint16(10, method, true);
      view.setUint32(16, crc, true); view.setUint32(20, packed.length, true); view.setUint32(24, size, true); view.setUint16(28, name.length, true); view.setUint32(42, offset, true);
    });
    body.push(local, name, packed);
    directory.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const directoryBytes: Uint8Array<ArrayBuffer> = join(directory);
  const end: Uint8Array<ArrayBuffer> = header(22, (view: DataView): void => {
    view.setUint32(0, 0x06054b50, true); view.setUint16(8, entries.length, true); view.setUint16(10, entries.length, true);
    view.setUint32(12, directoryBytes.length, true); view.setUint32(16, offset, true);
  });
  return join([...body, directoryBytes, end]);
}
