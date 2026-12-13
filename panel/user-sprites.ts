import { userCharacters, type Character, type CharacterAnimation } from './characters.ts';
import {
  MAX_MANIFEST_BYTES, MAX_PACK_BYTES, MAX_SHEET_BYTES, PACK_ANIMATIONS,
  autoScale, checkFit, checkSheet, extraNames, isExtraName, opaqueBounds, packId, packName, parsePack, readPngSize, sheetNames, sheetScale,
  type Bounds, type Measured, type PackAnimation, type PackManifest
} from './pack.ts';
import {
  PMD_REQUIRED, finishPmd, measureAnimation, parseAnimData, resolveAnimation, workSheetFits,
  type PmdBuilt, type PmdEntry
} from './pmd.ts';
import { openZip, sniffArchive, type SpriteFile } from './zip.ts';

export interface ImportResult {
  character: Character;
  added: boolean;
  note?: string;
}

interface StoredAnimation {
  blob: Blob;
  width: number;
  height: number;
  columns: number;
  row: number;
  bottomOffset: number;
  durations: number[];
  scale?: number;
  rotatedBottomOffsets?: number[];
  label?: string;
}

interface StoredPack {
  id: string;
  name: string;
  scale: number;
  animations: Record<string, StoredAnimation>;
}

const DATABASE: string = 'pokemon-agents.sprites';
const STORE: string = 'packs';
const urls: Map<Blob, string> = new Map<Blob, string>();

function requestResult<T>(idbRequest: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve: (value: T) => void, reject: (reason: Error) => void): void => {
    idbRequest.onsuccess = (): void => resolve(idbRequest.result);
    idbRequest.onerror = (): void => reject(idbRequest.error ?? new Error('IndexedDB request failed.'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available here, so imported sprites cannot be saved.'));
  }
  const open: IDBOpenDBRequest = indexedDB.open(DATABASE, 1);
  open.onupgradeneeded = (): void => { open.result.createObjectStore(STORE, { keyPath: 'id' }); };
  return requestResult(open);
}

function blobUrl(blob: Blob): string {
  const known: string | undefined = urls.get(blob);
  if (known) return known;
  const created: string = URL.createObjectURL(blob);
  urls.set(blob, created);
  return created;
}

function toCharacter(pack: StoredPack): Character {
  const animations: Record<string, CharacterAnimation> = {};
  for (const [name, stored] of Object.entries(pack.animations)) {
    const { blob, ...geometry }: StoredAnimation = stored;
    animations[name] = { path: blobUrl(blob), ...geometry };
  }
  return { id: pack.id, name: pack.name, scale: pack.scale, animations: animations as Character['animations'] };
}

function sortUserCharacters(): void {
  userCharacters.sort((a: Character, b: Character): number => a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id)));
}

export async function loadUserCharacters(): Promise<void> {
  const database: IDBDatabase = await openDatabase();
  try {
    const packs: StoredPack[] = await requestResult(database.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<StoredPack[]>);
    userCharacters.splice(0, userCharacters.length, ...packs.map(toCharacter));
    sortUserCharacters();
  } finally {
    database.close();
  }
}

function transactionDone(transaction: IDBTransaction, action: string): Promise<void> {
  return new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
    transaction.oncomplete = (): void => resolve();
    transaction.onerror = (): void => reject(transaction.error ?? new Error(`${action} failed.`));
    transaction.onabort = (): void => reject(transaction.error ?? new Error(`${action} was cancelled. The browser storage may be full.`));
  });
}

async function savePack(pack: StoredPack): Promise<void> {
  const database: IDBDatabase = await openDatabase();
  try {
    const transaction: IDBTransaction = database.transaction(STORE, 'readwrite');
    const done: Promise<void> = transactionDone(transaction, 'Saving the sprites');
    transaction.objectStore(STORE).put(pack);
    await done;
  } finally {
    database.close();
  }
}

export async function renamePack(character: Character, requested: string): Promise<void> {
  const name: string = packName(requested);
  if (!userCharacters.includes(character)) throw new Error('That sprite pack no longer exists.');
  const database: IDBDatabase = await openDatabase();
  try {
    const transaction: IDBTransaction = database.transaction(STORE, 'readwrite');
    const done: Promise<void> = transactionDone(transaction, 'Renaming the sprites');
    const store: IDBObjectStore = transaction.objectStore(STORE);
    const read: IDBRequest<StoredPack | undefined> = store.get(character.id);
    let missing: boolean = false;
    read.onsuccess = (): void => {
      if (!read.result) {
        missing = true;
        transaction.abort();
        return;
      }
      store.put({ ...read.result, name });
    };
    try {
      await done;
    } catch (error: unknown) {
      if (missing) throw new Error('That sprite pack no longer exists.');
      throw error;
    }
  } finally {
    database.close();
  }
  character.name = name;
  sortUserCharacters();
}

function releaseUrls(character: Character): void {
  const released: Set<string> = new Set<string>(Object.values(character.animations).flatMap((animation: CharacterAnimation | undefined): string[] => animation ? [animation.path] : []));
  for (const path of released) URL.revokeObjectURL(path);
  for (const [blob, url] of urls) {
    if (released.has(url)) urls.delete(blob);
  }
}

export async function deletePack(character: Character): Promise<void> {
  if (!userCharacters.includes(character)) throw new Error('That sprite pack no longer exists.');
  const database: IDBDatabase = await openDatabase();
  try {
    const transaction: IDBTransaction = database.transaction(STORE, 'readwrite');
    const done: Promise<void> = transactionDone(transaction, 'Deleting the sprites');
    transaction.objectStore(STORE).delete(character.id);
    await done;
  } finally {
    database.close();
  }
  userCharacters.splice(userCharacters.indexOf(character), 1);
  releaseUrls(character);
}

export async function decodeSheet(blob: Blob): Promise<ImageData> {
  const bitmap: ImageBitmap = await createImageBitmap(blob);
  try {
    const canvas: HTMLCanvasElement = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context: CanvasRenderingContext2D | null = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas is not available, so the sprite sheets cannot be measured.');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

function findFile(files: SpriteFile[], name: string, hint: string): SpriteFile {
  const file: SpriteFile | undefined = files.find((candidate: SpriteFile): boolean => candidate.name === name);
  if (!file) throw new Error(`Missing ${name}. ${hint}`);
  return file;
}

// Checks sizes before reading any bytes.
async function readSheets(files: SpriteFile[], names: string[], hint: string): Promise<Uint8Array<ArrayBuffer>[]> {
  let total: number = 0;
  for (const name of names) {
    const file: SpriteFile = findFile(files, name, hint);
    if (file.size > MAX_SHEET_BYTES) throw new Error(`${name} is ${Math.ceil(file.size / 1024)} KB; each sheet may be at most ${MAX_SHEET_BYTES / 1024} KB.`);
    total += file.size;
  }
  if (total > MAX_PACK_BYTES) throw new Error(`The sheets add up to ${Math.ceil(total / 1024)} KB; a pack may be at most ${MAX_PACK_BYTES / 1024} KB.`);
  return Promise.all(names.map(async (name: string): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await findFile(files, name, hint).arrayBuffer())));
}

async function decodeAll(names: string[], bytes: Uint8Array<ArrayBuffer>[], check: (name: string, bytes: Uint8Array) => { width: number; height: number }): Promise<{ blobs: Map<string, Blob>; pixels: Map<string, ImageData> }> {
  const blobs: Map<string, Blob> = new Map<string, Blob>();
  const pixels: Map<string, ImageData> = new Map<string, ImageData>();
  for (const [index, name] of names.entries()) {
    const size: { width: number; height: number } = check(name, bytes[index]);
    const blob: Blob = new Blob([bytes[index]], { type: 'image/png' });
    const image: ImageData = await decodeSheet(blob);
    if (image.width !== size.width || image.height !== size.height) throw new Error(`${name}: could not be read as a PNG.`);
    blobs.set(name, blob);
    pixels.set(name, image);
  }
  return { blobs, pixels };
}

// A pack that is already stored has the same id, so nothing is written twice.
async function keepPack(pack: StoredPack, note?: string): Promise<ImportResult> {
  const known: Character | undefined = userCharacters.find((character: Character): boolean => character.id === pack.id);
  if (known) return { character: known, added: false };
  await savePack(pack);
  const character: Character = toCharacter(pack);
  userCharacters.push(character);
  sortUserCharacters();
  return { character, added: true, note };
}

interface Sheet {
  blob: Blob;
  bytes: Uint8Array<ArrayBuffer>;
  image: ImageData;
}

type SheetRead = { sheet: Sheet } | { problem: string };

// What the thumbnail needs: the sheet, the frame geometry and how long each frame shows (ms).
export interface Preview {
  blob: Blob;
  width: number;
  height: number;
  columns: number;
  row: number;
  durations: number[];
  bounds: Bounds;
}

// One animation the zip offers beyond Walk, Idle and Sleep (or one of those, in Inspection.required).
export interface Candidate {
  key: string;
  label: string;
  frames: number;
  bytes: number;
  preview?: Preview;
  problem?: string;
}

// A zip that was read but not yet stored: the person decides which candidates to keep.
export interface Inspection {
  name: string;
  required: Candidate[];
  candidates: Candidate[];
  bytesFor(keys: ReadonlySet<string>): number;
  everything(): { keys: Set<string>; skipped: number };
  finish(keys: ReadonlySet<string>, skipped: number): Promise<ImportResult>;
}

interface Option<T> {
  candidate: Candidate;
  files: Map<string, number>;
  payload: T;
}

interface Report {
  kept: number;
  skipped: number;
  available: number;
}

// An optional sheet that is missing, too big or not a readable PNG gives the reason instead of a sheet.
async function readOptionalSheet(file: SpriteFile | undefined, name: string, check: (bytes: Uint8Array) => { width: number; height: number }): Promise<SheetRead> {
  if (!file) return { problem: `${name} is not in the zip.` };
  if (file.size > MAX_SHEET_BYTES) return { problem: `${name} is ${Math.ceil(file.size / 1024)} KB; each sheet may be at most ${MAX_SHEET_BYTES / 1024} KB.` };
  try {
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await file.arrayBuffer());
    const size: { width: number; height: number } = check(bytes);
    const blob: Blob = new Blob([bytes], { type: 'image/png' });
    const image: ImageData = await decodeSheet(blob);
    if (image.width !== size.width || image.height !== size.height) return { problem: `${name}: could not be read as a PNG.` };
    return { sheet: { blob, bytes, image } };
  } catch (error: unknown) {
    return { problem: error instanceof Error ? error.message : String(error) };
  }
}

function previewOf(blob: Blob, frame: { width: number; height: number; columns: number; row: number; durations: number[] }, bounds: Bounds): Preview {
  return { blob, width: frame.width, height: frame.height, columns: frame.columns, row: frame.row, durations: frame.durations, bounds };
}

function problemOption<T>(key: string, label: string, frames: number, problem: string, payload: T): Option<T> {
  return { candidate: { key, label, frames, bytes: 0, problem }, files: new Map<string, number>(), payload };
}

function skippedNote(skipped: number): string {
  return `${skipped} extra animation${skipped === 1 ? '' : 's'} skipped.`;
}

// required maps each required sheet file to its size. The total may not pass the pack limit.
function inspection<T>(name: string, required: Candidate[], requiredFiles: Map<string, number>, options: Option<T>[],
  build: (chosen: Option<T>[], report: Report) => Promise<ImportResult>): Inspection {
  const bytesFor = (keys: ReadonlySet<string>): number => {
    const counted: Map<string, number> = new Map<string, number>(requiredFiles);
    for (const option of options) {
      if (keys.has(option.candidate.key)) for (const [file, bytes] of option.files) counted.set(file, bytes);
    }
    return [...counted.values()].reduce((sum: number, bytes: number): number => sum + bytes, 0);
  };
  return {
    name,
    required,
    candidates: options.map((option: Option<T>): Candidate => option.candidate),
    bytesFor,
    // Every usable animation that still fits the pack limit, in the order the zip lists them.
    everything(): { keys: Set<string>; skipped: number } {
      const keys: Set<string> = new Set<string>();
      let skipped: number = 0;
      for (const option of options) {
        if (option.candidate.problem || bytesFor(new Set<string>([...keys, option.candidate.key])) > MAX_PACK_BYTES) skipped++;
        else keys.add(option.candidate.key);
      }
      return { keys, skipped };
    },
    async finish(keys: ReadonlySet<string>, skipped: number): Promise<ImportResult> {
      const chosen: Option<T>[] = options.filter((option: Option<T>): boolean => keys.has(option.candidate.key) && !option.candidate.problem);
      const total: number = bytesFor(new Set<string>(chosen.map((option: Option<T>): string => option.candidate.key)));
      if (total > MAX_PACK_BYTES) throw new Error(`The chosen sheets add up to ${Math.ceil(total / 1024)} KB; a pack may be at most ${MAX_PACK_BYTES / 1024} KB.`);
      return build(chosen, { kept: chosen.length, skipped, available: options.length });
    }
  };
}

interface PackExtra {
  stored: StoredAnimation;
  file: string;
  bytes: Uint8Array<ArrayBuffer>;
}

async function inspectPack(files: SpriteFile[]): Promise<Inspection> {
  const hint: string = 'Put every PNG it names in the zip next to pack.json.';
  const manifestFile: SpriteFile = findFile(files, 'pack.json', hint);
  if (manifestFile.size > MAX_MANIFEST_BYTES) throw new Error(`pack.json is larger than ${MAX_MANIFEST_BYTES / 1024} KB.`);
  const manifest: PackManifest = parsePack(await manifestFile.text());
  const names: string[] = sheetNames(manifest);
  const bytes: Uint8Array<ArrayBuffer>[] = await readSheets(files, names, hint);
  const { blobs, pixels }: { blobs: Map<string, Blob>; pixels: Map<string, ImageData> } =
    await decodeAll(names, bytes, (name: string, data: Uint8Array): { width: number; height: number } => checkSheet(name, data, manifest));
  const measured: Record<string, Measured> = {};
  for (const name of PACK_ANIMATIONS) {
    const animation: PackAnimation = manifest.animations[name];
    const image: ImageData = pixels.get(animation.file)!;
    const bounds: Measured['bounds'] = opaqueBounds(image.data, image.width, animation, `${animation.file} (${name})`);
    measured[name] = { animation, bounds, bottomOffset: animation.height - bounds.bottom };
  }
  const scale: number = manifest.scale ?? autoScale(measured.walk, measured.idle, measured.sleep);
  const animations: Record<string, StoredAnimation> = {};
  const required: Candidate[] = [];
  for (const name of PACK_ANIMATIONS) {
    const animation: PackAnimation = manifest.animations[name];
    animations[name] = {
      blob: blobs.get(animation.file)!, width: animation.width, height: animation.height,
      columns: animation.columns, row: animation.row, bottomOffset: measured[name].bottomOffset, durations: animation.durations
    };
    required.push({ key: name, label: `${name[0].toUpperCase()}${name.slice(1)}`, frames: animation.columns, bytes: blobs.get(animation.file)!.size, preview: previewOf(blobs.get(animation.file)!, animation, measured[name].bounds) });
  }
  // Extra animations are plain loops. A file shared with walk, idle or sleep is reused at no cost.
  const sheets: Map<string, SheetRead> = new Map<string, SheetRead>(
    names.map((name: string, index: number): [string, SheetRead] => [name, { sheet: { blob: blobs.get(name)!, bytes: bytes[index], image: pixels.get(name)! } }]));
  const options: Option<PackExtra | undefined>[] = [];
  for (const name of extraNames(manifest)) {
    const animation: PackAnimation = manifest.animations[name];
    const key: string = name.toLowerCase();
    if (!sheets.has(animation.file)) {
      sheets.set(animation.file, await readOptionalSheet(files.find((file: SpriteFile): boolean => file.name === animation.file), animation.file,
        (data: Uint8Array): { width: number; height: number } => readPngSize(animation.file, data)));
    }
    const read: SheetRead = sheets.get(animation.file)!;
    if ('problem' in read) {
      options.push(problemOption(key, name, animation.columns, read.problem, undefined));
      continue;
    }
    try {
      checkFit(animation.file, name, animation, read.sheet.image.width, read.sheet.image.height);
      const bounds: Measured['bounds'] = opaqueBounds(read.sheet.image.data, read.sheet.image.width, animation, `${animation.file} (${name})`);
      const stored: StoredAnimation = {
        blob: read.sheet.blob, width: animation.width, height: animation.height, columns: animation.columns, row: animation.row,
        bottomOffset: animation.height - bounds.bottom, durations: animation.durations, scale: sheetScale(scale, animation.width, bounds), label: name
      };
      options.push({
        candidate: { key, label: name, frames: animation.columns, bytes: read.sheet.bytes.length, preview: previewOf(read.sheet.blob, animation, bounds) },
        files: new Map<string, number>([[animation.file, read.sheet.bytes.length]]),
        payload: { stored, file: animation.file, bytes: read.sheet.bytes }
      });
    } catch (error: unknown) {
      options.push(problemOption(key, name, animation.columns, error instanceof Error ? error.message : String(error), undefined));
    }
  }
  const requiredFiles: Map<string, number> = new Map<string, number>(names.map((name: string, index: number): [string, number] => [name, bytes[index].length]));
  return inspection(manifest.name, required, requiredFiles, options, async (chosen: Option<PackExtra | undefined>[], report: Report): Promise<ImportResult> => {
    const kept: Record<string, StoredAnimation> = { ...animations };
    const allBytes: Uint8Array<ArrayBuffer>[] = [...bytes];
    const seen: Set<string> = new Set<string>(names);
    for (const option of chosen) {
      const extra: PackExtra = option.payload!;
      kept[option.candidate.key] = extra.stored;
      if (seen.has(extra.file)) continue;
      seen.add(extra.file);
      allBytes.push(extra.bytes);
    }
    const identity: object = extraNames(manifest).length === 0 ? manifest : { manifest, chosen: chosen.map((option: Option<PackExtra | undefined>): string => option.candidate.key) };
    return keepPack({ id: await packId(identity, allBytes), name: manifest.name, scale, animations: kept }, report.skipped > 0 ? skippedNote(report.skipped) : undefined);
  });
}

interface PmdExtra {
  key: string;
  requested: string;
  entry: PmdEntry;
  sheet: Sheet;
  built: PmdBuilt;
}

// Shock turns in 8 directions and the Tumble pair travels; they keep their own rules.
const PMD_SPECIAL: string[] = ['Shock', 'Tumble', 'TumbleBack'];

// One choice of sheets: a single animation, or the Tumble pair that is kept or dropped together.
async function pmdOption(files: SpriteFile[], key: string, label: string, group: [string, PmdEntry][]): Promise<Option<PmdExtra[]>> {
  const items: PmdExtra[] = [];
  const sizes: Map<string, number> = new Map<string, number>();
  const frames: number = group[0][1].ticks.length;
  for (const [requested, entry] of group) {
    const file: string = `${entry.name}-Anim.png`;
    const read: SheetRead = await readOptionalSheet(files.find((candidate: SpriteFile): boolean => candidate.name === file), file,
      (data: Uint8Array): { width: number; height: number } => readPngSize(file, data));
    if ('problem' in read) return problemOption(key, label, frames, read.problem, []);
    const { image }: Sheet = read.sheet;
    if (PMD_SPECIAL.includes(requested) && !workSheetFits(requested, entry, image.width, image.height)) {
      return problemOption(key, label, frames, requested === 'Shock' ? 'Shock needs 8 direction rows.' : 'Tumble and TumbleBack need at least 2 frames each.', []);
    }
    try {
      items.push({ key: requested.toLowerCase(), requested, entry, sheet: read.sheet, built: measureAnimation(requested, entry, image.width, image.height, image.data) });
    } catch (error: unknown) {
      return problemOption(key, label, frames, error instanceof Error ? error.message : String(error), []);
    }
    sizes.set(file, read.sheet.bytes.length);
  }
  const { sheet, built }: PmdExtra = items[0];
  const bytes: number = [...sizes.values()].reduce((sum: number, size: number): number => sum + size, 0);
  return { candidate: { key, label, frames, bytes, preview: previewOf(sheet.blob, built.geometry, built.bounds) }, files: sizes, payload: items };
}

// Every sheet beyond Walk, Idle and Sleep that the zip holds: Shock, the Tumble pair, then the other listed animations by name.
// Aliases (CopyOf) are hidden and sheets the zip does not hold are ignored. Unusable ones are listed with the reason.
async function readPmdOptions(files: SpriteFile[], entries: Map<string, PmdEntry>): Promise<Option<PmdExtra[]>[]> {
  const hasSheet = (entry: PmdEntry): boolean => files.some((file: SpriteFile): boolean => file.name === `${entry.name}-Anim.png`);
  const special: [string, PmdEntry][] = [];
  for (const requested of PMD_SPECIAL) {
    const entry: PmdEntry | undefined = resolveAnimation(entries, requested);
    if (entry && hasSheet(entry)) special.push([requested, entry]);
  }
  const options: Option<PmdExtra[]>[] = [];
  const shock: [string, PmdEntry][] = special.filter(([requested]: [string, PmdEntry]): boolean => requested === 'Shock');
  const pair: [string, PmdEntry][] = special.filter(([requested]: [string, PmdEntry]): boolean => requested !== 'Shock');
  if (shock.length === 1) options.push(await pmdOption(files, 'shock', 'Shock', shock));
  if (pair.length === 2) options.push(await pmdOption(files, 'tumble', 'Tumble', pair));
  else if (pair.length === 1) options.push(problemOption('tumble', 'Tumble', pair[0][1].ticks.length, 'Tumble needs both the Tumble and TumbleBack sheets.', []));
  const reserved: string[] = ['walk', 'idle', 'sleep', ...PMD_SPECIAL.map((name: string): string => name.toLowerCase())];
  const other: PmdEntry[] = [...entries.values()].filter((entry: PmdEntry): boolean => entry.copyOf === undefined && !reserved.includes(entry.name.toLowerCase()) && hasSheet(entry));
  const keys: Set<string> = new Set<string>();
  for (const entry of other.sort((a: PmdEntry, b: PmdEntry): number => a.name.localeCompare(b.name))) {
    const key: string = entry.name.toLowerCase();
    if (!isExtraName(entry.name)) {
      options.push(problemOption(`bad:${entry.name}`, entry.name, entry.ticks.length, 'The name cannot be saved. Use letters, digits, spaces, - or _.', []));
    } else if (keys.has(key)) {
      options.push(problemOption(`repeat:${entry.name}`, entry.name, entry.ticks.length, 'Another animation has the same name apart from capital letters.', []));
    } else {
      keys.add(key);
      options.push(await pmdOption(files, key, entry.name, [[entry.name, entry]]));
    }
  }
  return options;
}

// PMD SpriteCollab folder: AnimData.xml plus the *-Anim.png sheets it names.
async function inspectPmd(files: SpriteFile[]): Promise<Inspection> {
  const hint: string = 'Put the PNG sheets next to AnimData.xml in the zip.';
  const xmlFile: SpriteFile = findFile(files, 'AnimData.xml', hint);
  if (xmlFile.size > MAX_MANIFEST_BYTES * 4) throw new Error(`AnimData.xml is larger than ${MAX_MANIFEST_BYTES * 4 / 1024} KB.`);
  const entries: Map<string, PmdEntry> = parseAnimData(await xmlFile.text());
  const wanted: Map<string, PmdEntry> = new Map<string, PmdEntry>();
  for (const requested of PMD_REQUIRED) {
    const entry: PmdEntry | undefined = resolveAnimation(entries, requested);
    if (!entry) throw new Error(`AnimData.xml has no ${requested} animation.`);
    wanted.set(requested, entry);
  }
  const names: string[] = [...new Set([...wanted.values()].map((entry: PmdEntry): string => `${entry.name}-Anim.png`))];
  const bytes: Uint8Array<ArrayBuffer>[] = await readSheets(files, names, hint);
  const { blobs, pixels }: { blobs: Map<string, Blob>; pixels: Map<string, ImageData> } =
    await decodeAll(names, bytes, readPngSize);
  const built: Record<string, PmdBuilt> = {};
  const required: Candidate[] = [];
  for (const [requested, entry] of wanted) {
    const image: ImageData = pixels.get(`${entry.name}-Anim.png`)!;
    const item: PmdBuilt = measureAnimation(requested, entry, image.width, image.height, image.data);
    built[requested.toLowerCase()] = item;
    const blob: Blob = blobs.get(`${entry.name}-Anim.png`)!;
    required.push({ key: requested.toLowerCase(), label: requested, frames: entry.ticks.length, bytes: blob.size, preview: previewOf(blob, item.geometry, item.bounds) });
  }
  const options: Option<PmdExtra[]>[] = await readPmdOptions(files, entries);
  const requiredFiles: Map<string, number> = new Map<string, number>(names.map((name: string, index: number): [string, number] => [name, bytes[index].length]));
  return inspection('PMD sprite', required, requiredFiles, options, async (chosen: Option<PmdExtra[]>[], report: Report): Promise<ImportResult> => {
    const extras: PmdExtra[] = chosen.flatMap((option: Option<PmdExtra[]>): PmdExtra[] => option.payload);
    const all: Record<string, PmdBuilt> = { ...built };
    for (const extra of extras) all[extra.key] = extra.built;
    const scale: number = finishPmd(all);
    const animations: Record<string, StoredAnimation> = {};
    for (const [requested, entry] of wanted) {
      animations[requested.toLowerCase()] = { blob: blobs.get(`${entry.name}-Anim.png`)!, ...all[requested.toLowerCase()].geometry };
    }
    for (const { key, requested, entry, sheet } of extras) {
      animations[key] = { blob: sheet.blob, ...all[key].geometry, ...(PMD_SPECIAL.includes(requested) ? {} : { label: entry.name }) };
    }
    const used: [string, PmdEntry][] = [...wanted, ...extras.map(({ requested, entry }: PmdExtra): [string, PmdEntry] => [requested, entry])];
    const identity: object = used.map(([requested, entry]: [string, PmdEntry]): object => ({ requested, file: entry.name, width: entry.width, height: entry.height, ticks: entry.ticks }));
    const allBytes: Uint8Array<ArrayBuffer>[] = [...bytes, ...extras.map(({ sheet }: PmdExtra): Uint8Array<ArrayBuffer> => sheet.bytes)];
    const extraNote: string = report.kept === 0
      ? ` No Work animations: ${report.skipped > 0 ? skippedNote(report.skipped).replace(/\.$/, '') : report.available === 0 ? 'the zip has no sheets besides Walk, Idle and Sleep' : 'none were chosen'}.`
      : report.skipped > 0 ? ` ${skippedNote(report.skipped)}` : '';
    return keepPack({ id: await packId({ pmd: identity }, allBytes), name: 'PMD sprite', scale, animations }, `Rename it in the ⋯ menu.${extraNote}`);
  });
}

const MAX_ZIP_BYTES: number = 64 * 1024 * 1024;

async function inspectFiles(files: SpriteFile[]): Promise<Inspection> {
  const hasPack: boolean = files.some((file: SpriteFile): boolean => file.name === 'pack.json');
  const hasPmd: boolean = files.some((file: SpriteFile): boolean => file.name === 'AnimData.xml');
  if (hasPack && hasPmd) throw new Error('The zip has both pack.json and AnimData.xml. Put only one of them in the zip.');
  return hasPmd ? inspectPmd(files) : inspectPack(files);
}

// One .zip archive of one sprite folder; loose files are not accepted. Nothing is stored until finish() is called.
export async function inspectSprites(files: File[]): Promise<Inspection> {
  if (files.length !== 1) throw new Error('Select one .zip archive of the sprite folder. Loose files are not accepted.');
  const [file]: File[] = files;
  const kind: string | undefined = await sniffArchive(file);
  if (kind === undefined) throw new Error('Select one .zip archive of the sprite folder. Loose files are not accepted.');
  if (kind !== 'zip') throw new Error(`${kind} archives are not supported. Re-save it as a .zip.`);
  if (file.size > MAX_ZIP_BYTES) throw new Error(`The zip is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB.`);
  return inspectFiles(await openZip(file));
}
