// What the importer needs from a file; a File or a lazily read zip entry both fit.
export interface SpriteFile {
  name: string;
  size: number;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const MAX_ENTRIES: number = 5000;
const MAX_ENTRY_BYTES: number = 4 * 1024 * 1024;

interface ZipEntry {
  path: string;
  method: number;
  compressed: number;
  size: number;
  crc: number;
  offset: number;
}

const CRC_TABLE: Uint32Array = Uint32Array.from({ length: 256 }, (_: unknown, index: number): number => {
  let value: number = index;
  for (let bit: number = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc: number = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const SIGNATURES: [string, number[]][] = [
  ['zip', [0x50, 0x4b, 3, 4]], ['zip', [0x50, 0x4b, 5, 6]], ['zip', [0x50, 0x4b, 7, 8]],
  ['RAR', [0x52, 0x61, 0x72, 0x21, 0x1a, 7]], ['7z', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]],
  ['gzip', [0x1f, 0x8b]], ['bzip2', [0x42, 0x5a, 0x68]], ['xz', [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0]]
];

// Which archive a file is, judged by its first bytes and not its name; undefined when it is not an archive.
export async function sniffArchive(blob: Blob): Promise<string | undefined> {
  const head: Uint8Array = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
  const known: [string, number[]] | undefined = SIGNATURES.find(([, signature]: [string, number[]]): boolean => signature.every((byte: number, index: number): boolean => head[index] === byte));
  if (known) return known[0];
  return new TextDecoder().decode(head.subarray(257, 262)) === 'ustar' ? 'tar' : undefined;
}

function corrupt(): Error {
  return new Error('The zip file is damaged.');
}

async function readEntries(zip: Blob): Promise<ZipEntry[]> {
  const tail: Uint8Array = new Uint8Array(await zip.slice(Math.max(0, zip.size - 65557)).arrayBuffer());
  const tailView: DataView = new DataView(tail.buffer);
  let end: number = tail.length - 22;
  while (end >= 0 && tailView.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a zip file.');
  const count: number = tailView.getUint16(end + 10, true);
  const size: number = tailView.getUint32(end + 12, true);
  const offset: number = tailView.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new Error('Zip64 archives are not supported.');
  if (count > MAX_ENTRIES) throw new Error(`The zip has more than ${MAX_ENTRIES} files.`);
  if (offset + size > zip.size) throw corrupt();
  const directory: Uint8Array = new Uint8Array(await zip.slice(offset, offset + size).arrayBuffer());
  const view: DataView = new DataView(directory.buffer);
  const entries: ZipEntry[] = [];
  let at: number = 0;
  for (let index: number = 0; index < count; index++) {
    if (at + 46 > directory.length || view.getUint32(at, true) !== 0x02014b50) throw corrupt();
    const nameLength: number = view.getUint16(at + 28, true);
    const skip: number = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (at + 46 + skip > directory.length) throw corrupt();
    if (view.getUint16(at + 8, true) & 1) throw new Error('Encrypted zips are not supported.');
    entries.push({
      path: new TextDecoder().decode(directory.subarray(at + 46, at + 46 + nameLength)).replaceAll('\\', '/'),
      method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true),
      compressed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), offset: view.getUint32(at + 42, true)
    });
    at += 46 + skip;
  }
  return entries;
}

async function inflate(packed: Blob, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader: ReadableStreamDefaultReader<Uint8Array> = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out: Uint8Array<ArrayBuffer> = new Uint8Array(size);
  let length: number = 0;
  for (;;) {
    const { done, value }: ReadableStreamReadResult<Uint8Array> = await reader.read();
    if (done) break;
    if (length + value.length > size) {
      await reader.cancel();
      throw corrupt();
    }
    out.set(value, length);
    length += value.length;
  }
  if (length !== size) throw corrupt();
  return out;
}

// Reads and checks one entry when asked; callers look at size first.
async function readEntry(zip: Blob, entry: ZipEntry, name: string): Promise<Uint8Array<ArrayBuffer>> {
  if (entry.size > MAX_ENTRY_BYTES) throw new Error(`${name}: larger than ${MAX_ENTRY_BYTES / 1024 / 1024} MB inside the zip.`);
  const header: DataView = new DataView(await zip.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw corrupt();
  const start: number = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  if (start + entry.compressed > zip.size) throw corrupt();
  const packed: Blob = zip.slice(start, start + entry.compressed);
  let data: Uint8Array<ArrayBuffer>;
  if (entry.method === 0) {
    if (entry.compressed !== entry.size) throw corrupt();
    data = new Uint8Array(await packed.arrayBuffer());
  } else if (entry.method === 8) {
    data = await inflate(packed, entry.size);
  } else {
    throw new Error(`${name}: unsupported zip compression method ${entry.method}.`);
  }
  if (crc32(data) !== entry.crc) throw new Error(`${name}: the zip entry is damaged.`);
  return data;
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function folderOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

// Files of the one sprite folder inside the zip: the shallowest folder that holds pack.json or AnimData.xml.
export async function openZip(zip: Blob): Promise<SpriteFile[]> {
  const entries: ZipEntry[] = (await readEntries(zip)).filter((entry: ZipEntry): boolean =>
    !entry.path.endsWith('/') && !entry.path.split('/').includes('__MACOSX') && baseName(entry.path) !== '.DS_Store');
  const markers: ZipEntry[] = entries.filter((entry: ZipEntry): boolean => ['pack.json', 'AnimData.xml'].includes(baseName(entry.path)));
  if (markers.length === 0) throw new Error('The zip has no pack.json or AnimData.xml.');
  const depth = (entry: ZipEntry): number => entry.path.split('/').length;
  const shallowest: number = Math.min(...markers.map(depth));
  const folders: Set<string> = new Set<string>(markers.filter((entry: ZipEntry): boolean => depth(entry) === shallowest).map((entry: ZipEntry): string => folderOf(entry.path)));
  if (folders.size > 1) throw new Error('The zip holds more than one sprite folder. Zip a single folder.');
  const [folder]: string[] = [...folders];
  return entries.filter((entry: ZipEntry): boolean => folderOf(entry.path) === folder).map((entry: ZipEntry): SpriteFile => {
    const name: string = baseName(entry.path);
    return {
      name,
      size: entry.size,
      async arrayBuffer(): Promise<ArrayBuffer> { return (await readEntry(zip, entry, name)).buffer; },
      async text(): Promise<string> { return new TextDecoder().decode(await readEntry(zip, entry, name)); }
    };
  });
}
