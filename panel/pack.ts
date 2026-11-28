export const MAX_MANIFEST_BYTES: number = 64 * 1024;
export const MAX_SHEET_BYTES: number = 256 * 1024;
export const MAX_PACK_BYTES: number = 1024 * 1024;
export const MAX_SHEET_SIDE: number = 2048;
const MAX_NAME_LENGTH: number = 40;
const CONTROL_CHARACTERS: RegExp = /[\u0000-\u001f\u007f]/;

export type PackAnimationName = 'walk' | 'idle' | 'sleep';
export const PACK_ANIMATIONS: readonly PackAnimationName[] = ['walk', 'idle', 'sleep'];

export interface PackAnimation {
  file: string;
  width: number;
  height: number;
  columns: number;
  row: number;
  durations: number[];
}

export interface PackManifest {
  name: string;
  scale?: number;
  animations: Record<PackAnimationName, PackAnimation>;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Measured {
  animation: Pick<PackAnimation, 'width' | 'height'>;
  bounds: Bounds;
  bottomOffset: number;
}

function fail(message: string): never {
  throw new Error(`pack.json: ${message}`);
}

function plainObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function onlyKeys(object: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) fail(`${label} has unknown key "${key}". Allowed: ${allowed.join(', ')}.`);
  }
}

function integer(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return value as number;
}

function positive(value: unknown, label: string, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) {
    fail(`${label} must be a number above 0 and at most ${max}.`);
  }
  return value as number;
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const trimmed: string = (value as string).trim();
  if (trimmed.length < 1 || trimmed.length > max || CONTROL_CHARACTERS.test(trimmed)) {
    fail(`${label} must be 1 to ${max} characters with no control characters.`);
  }
  return trimmed;
}

function sheetFile(value: unknown, label: string): string {
  const file: string = text(value, label, 100);
  if (file.startsWith('.') || /[\\/]/.test(file) || !file.toLowerCase().endsWith('.png')) {
    fail(`${label} must be a PNG file name in the same folder, like "walk.png".`);
  }
  return file;
}

function parseAnimation(value: unknown, label: string): PackAnimation {
  const object: Record<string, unknown> = plainObject(value, label);
  onlyKeys(object, ['file', 'width', 'height', 'columns', 'row', 'durations'], label);
  const columns: number = integer(object.columns, `${label}.columns`, 1, 64);
  if (!Array.isArray(object.durations) || object.durations.length !== columns) {
    fail(`${label}.durations must list one time in milliseconds for each of the ${columns} columns.`);
  }
  return {
    file: sheetFile(object.file, `${label}.file`),
    width: integer(object.width, `${label}.width`, 1, 256),
    height: integer(object.height, `${label}.height`, 1, 256),
    columns,
    row: integer(object.row, `${label}.row`, 0, 63),
    durations: (object.durations as unknown[]).map((duration: unknown, index: number): number =>
      positive(duration, `${label}.durations[${index}]`, 10000))
  };
}

export function parsePack(source: string): PackManifest {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch (error: unknown) {
    fail(`not valid JSON (${error instanceof Error ? error.message : String(error)}).`);
  }
  const object: Record<string, unknown> = plainObject(json, 'file');
  onlyKeys(object, ['name', 'scale', 'animations'], 'file');
  const animations: Record<string, unknown> = plainObject(object.animations, 'animations');
  onlyKeys(animations, PACK_ANIMATIONS, 'animations');
  for (const name of PACK_ANIMATIONS) {
    if (animations[name] === undefined) fail(`animations.${name} is required.`);
  }
  const manifest: PackManifest = {
    name: text(object.name, 'name', MAX_NAME_LENGTH),
    animations: {
      walk: parseAnimation(animations.walk, 'animations.walk'),
      idle: parseAnimation(animations.idle, 'animations.idle'),
      sleep: parseAnimation(animations.sleep, 'animations.sleep')
    }
  };
  if (object.scale !== undefined) manifest.scale = positive(object.scale, 'scale', 8);
  return manifest;
}

export function packName(value: string): string {
  const name: string = value.trim();
  if (name.length < 1 || name.length > MAX_NAME_LENGTH || CONTROL_CHARACTERS.test(name)) {
    throw new Error(`Name must be 1 to ${MAX_NAME_LENGTH} characters with no control characters.`);
  }
  return name;
}

// Each PNG once, in walk, idle, sleep order.
export function sheetNames(manifest: PackManifest): string[] {
  return [...new Set(PACK_ANIMATIONS.map((name: PackAnimationName): string => manifest.animations[name].file))];
}

export function readPngSize(file: string, bytes: Uint8Array): { width: number; height: number } {
  const signature: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 33 || !signature.every((byte: number, index: number): boolean => bytes[index] === byte)) {
    throw new Error(`${file}: not a PNG file.`);
  }
  const view: DataView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw new Error(`${file}: PNG header is damaged.`);
  const width: number = view.getUint32(16);
  const height: number = view.getUint32(20);
  if (width < 1 || height < 1 || width > MAX_SHEET_SIDE || height > MAX_SHEET_SIDE) {
    throw new Error(`${file}: image is ${width}×${height} px; each side must be 1 to ${MAX_SHEET_SIDE}.`);
  }
  return { width, height };
}

export function checkSheet(file: string, bytes: Uint8Array, manifest: PackManifest): { width: number; height: number } {
  const { width, height }: { width: number; height: number } = readPngSize(file, bytes);
  for (const name of PACK_ANIMATIONS) {
    const animation: PackAnimation = manifest.animations[name];
    if (animation.file !== file) continue;
    if (width !== animation.width * animation.columns) {
      throw new Error(`${file}: ${name} needs width × columns = ${animation.width * animation.columns} px, but the image is ${width} px wide.`);
    }
    if ((animation.row + 1) * animation.height > height) {
      throw new Error(`${file}: ${name} row ${animation.row} is below the bottom of the ${height} px tall image.`);
    }
  }
  return { width, height };
}

// Same rule as tools/bundle-sprites.py: every non-transparent pixel in the animation's row, all frames.
export function opaqueBounds(rgba: ArrayLike<number>, sheetWidth: number, animation: Pick<PackAnimation, 'width' | 'height' | 'row'>, label: string): Bounds {
  const bounds: Bounds = { left: animation.width, top: animation.height, right: 0, bottom: 0 };
  for (let y: number = animation.row * animation.height; y < (animation.row + 1) * animation.height; y++) {
    for (let x: number = 0; x < sheetWidth; x++) {
      if (rgba[(y * sheetWidth + x) * 4 + 3] === 0) continue;
      const frameX: number = x % animation.width;
      const frameY: number = y % animation.height;
      bounds.left = Math.min(bounds.left, frameX);
      bounds.top = Math.min(bounds.top, frameY);
      bounds.right = Math.max(bounds.right, frameX + 1);
      bounds.bottom = Math.max(bounds.bottom, frameY + 1);
    }
  }
  if (bounds.right === 0) throw new Error(`${label}: row ${animation.row} is fully transparent.`);
  return bounds;
}

// Same rule as the Python tool for walk, idle and sleep: fit about 50 px tall and 88 px wide.
export function autoScale(walk: Measured, idle: Measured, sleep: Measured): number {
  let scale: number = 50 / Math.max(...[walk, idle].map((item: Measured): number =>
    Math.max(item.bounds.right - item.bounds.left, item.bounds.bottom - item.bounds.top)));
  for (const { animation, bounds, bottomOffset } of [walk, idle, sleep]) {
    scale = Math.min(
      scale,
      88 / (2 * Math.max(animation.width / 2 - bounds.left, bounds.right - animation.width / 2)),
      50 / (animation.height - bottomOffset - bounds.top)
    );
  }
  return scale;
}

export async function packId(manifest: object, sheets: Uint8Array[]): Promise<string> {
  const header: Uint8Array = new TextEncoder().encode(JSON.stringify({ manifest, sizes: sheets.map((sheet: Uint8Array): number => sheet.length) }));
  const input: Uint8Array<ArrayBuffer> = new Uint8Array(header.length + sheets.reduce((sum: number, sheet: Uint8Array): number => sum + sheet.length, 0));
  input.set(header);
  let offset: number = header.length;
  for (const sheet of sheets) {
    input.set(sheet, offset);
    offset += sheet.length;
  }
  const digest: ArrayBuffer = await crypto.subtle.digest('SHA-256', input);
  return `user:${[...new Uint8Array(digest)].slice(0, 8).map((byte: number): string => byte.toString(16).padStart(2, '0')).join('')}`;
}
