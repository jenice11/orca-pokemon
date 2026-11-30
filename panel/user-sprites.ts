import { userCharacters, type Character } from './characters.ts';
import {
  MAX_MANIFEST_BYTES, MAX_PACK_BYTES, MAX_SHEET_BYTES, PACK_ANIMATIONS,
  autoScale, checkSheet, opaqueBounds, packId, packName, parsePack, readPngSize, sheetNames,
  type Measured, type PackAnimation, type PackManifest
} from './pack.ts';
import {
  PMD_REQUIRED, PMD_WORK, finishPmd, measureAnimation, parseAnimData, resolveAnimation, workSheetFits,
  type PmdBuilt, type PmdEntry
} from './pmd.ts';
import type { SpriteAnimation } from './sprites.ts';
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
  const animations: Record<string, SpriteAnimation> = {};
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
  const released: Set<string> = new Set<string>(Object.values(character.animations).map((animation: SpriteAnimation): string => animation.path));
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

async function importPack(files: SpriteFile[]): Promise<ImportResult> {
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
  const animations: Record<string, StoredAnimation> = {};
  for (const name of PACK_ANIMATIONS) {
    const animation: PackAnimation = manifest.animations[name];
    animations[name] = {
      blob: blobs.get(animation.file)!, width: animation.width, height: animation.height,
      columns: animation.columns, row: animation.row, bottomOffset: measured[name].bottomOffset, durations: animation.durations
    };
  }
  return keepPack({
    id: await packId(manifest, bytes), name: manifest.name,
    scale: manifest.scale ?? autoScale(measured.walk, measured.idle, measured.sleep), animations
  });
}

// PMD SpriteCollab folder: AnimData.xml plus the *-Anim.png sheets it names.
async function importPmd(files: SpriteFile[]): Promise<ImportResult> {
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
  // Work animations are all or nothing: the Work menu needs Shock, Tumble and TumbleBack.
  const work: Map<string, PmdEntry> = new Map<string, PmdEntry>();
  for (const requested of PMD_WORK) {
    const entry: PmdEntry | undefined = resolveAnimation(entries, requested);
    if (entry && files.some((file: SpriteFile): boolean => file.name === `${entry.name}-Anim.png`)) work.set(requested, entry);
  }
  const hasWorkSheets: boolean = work.size === PMD_WORK.length;
  if (hasWorkSheets) for (const [requested, entry] of work) wanted.set(requested, entry);
  const names: string[] = [...new Set([...wanted.values()].map((entry: PmdEntry): string => `${entry.name}-Anim.png`))];
  const bytes: Uint8Array<ArrayBuffer>[] = await readSheets(files, names, hint);
  const { blobs, pixels }: { blobs: Map<string, Blob>; pixels: Map<string, ImageData> } =
    await decodeAll(names, bytes, readPngSize);
  // The sheets of a partial set were not read, so only a full set is measured.
  const hasWork: boolean = hasWorkSheets && [...work].every(([requested, entry]: [string, PmdEntry]): boolean => {
    const image: ImageData = pixels.get(`${entry.name}-Anim.png`)!;
    return workSheetFits(requested, entry, image.width, image.height);
  });
  if (hasWorkSheets && !hasWork) for (const requested of work.keys()) wanted.delete(requested);
  const built: Record<string, PmdBuilt> = {};
  for (const [requested, entry] of wanted) {
    const image: ImageData = pixels.get(`${entry.name}-Anim.png`)!;
    built[requested.toLowerCase()] = measureAnimation(requested, entry, image.width, image.height, image.data);
  }
  const scale: number = finishPmd(built);
  const animations: Record<string, StoredAnimation> = {};
  for (const [requested, entry] of wanted) {
    animations[requested.toLowerCase()] = { blob: blobs.get(`${entry.name}-Anim.png`)!, ...built[requested.toLowerCase()].geometry };
  }
  const identity: object = [...wanted].map(([requested, entry]: [string, PmdEntry]): object => ({ requested, file: entry.name, width: entry.width, height: entry.height, ticks: entry.ticks }));
  const noWork: string = hasWorkSheets
    ? 'they need 8 direction rows in Shock and at least 2 frames in Tumble and TumbleBack'
    : 'they need the Shock, Tumble and TumbleBack sheets';
  const note: string = hasWork ? 'Use the pencil to name it.' : `Use the pencil to name it. No Work animations: ${noWork}.`;
  return keepPack({ id: await packId({ pmd: identity }, bytes), name: 'PMD sprite', scale, animations }, note);
}

const MAX_ZIP_BYTES: number = 64 * 1024 * 1024;

async function importFiles(files: SpriteFile[]): Promise<ImportResult> {
  const hasPack: boolean = files.some((file: SpriteFile): boolean => file.name === 'pack.json');
  const hasPmd: boolean = files.some((file: SpriteFile): boolean => file.name === 'AnimData.xml');
  if (hasPack && hasPmd) throw new Error('The zip has both pack.json and AnimData.xml. Put only one of them in the zip.');
  return hasPmd ? importPmd(files) : importPack(files);
}

// One .zip archive of one sprite folder; loose files are not accepted.
export async function importSprites(files: File[]): Promise<ImportResult> {
  if (files.length !== 1) throw new Error('Select one .zip archive of the sprite folder. Loose files are not accepted.');
  const [file]: File[] = files;
  const kind: string | undefined = await sniffArchive(file);
  if (kind === undefined) throw new Error('Select one .zip archive of the sprite folder. Loose files are not accepted.');
  if (kind !== 'zip') throw new Error(`${kind} archives are not supported. Re-save it as a .zip.`);
  if (file.size > MAX_ZIP_BYTES) throw new Error(`The zip is larger than ${MAX_ZIP_BYTES / 1024 / 1024} MB.`);
  return importFiles(await openZip(file));
}
