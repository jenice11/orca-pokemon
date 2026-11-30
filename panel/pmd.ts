import { autoScale, opaqueBounds, type Bounds, type Measured } from './pack.ts';

export const PMD_REQUIRED: readonly string[] = ['Walk', 'Idle', 'Sleep'];
export const PMD_WORK: readonly string[] = ['Shock', 'Tumble', 'TumbleBack'];
const SHOCK_DIRECTIONS: number = 8;

export interface PmdEntry {
  name: string;
  copyOf?: string;
  width: number;
  height: number;
  ticks: number[];
}

export interface PmdGeometry {
  width: number;
  height: number;
  columns: number;
  row: number;
  bottomOffset: number;
  durations: number[];
  scale?: number;
  rotatedBottomOffsets?: number[];
}

export interface PmdBuilt {
  geometry: PmdGeometry;
  bounds: Bounds;
}

export function parseAnimData(source: string): Map<string, PmdEntry> {
  const document: XMLDocument = new DOMParser().parseFromString(source, 'application/xml');
  if (document.querySelector('parsererror')) throw new Error('AnimData.xml is not valid XML.');
  const entries: Map<string, PmdEntry> = new Map<string, PmdEntry>();
  for (const anim of Array.from(document.querySelectorAll('AnimData > Anims > Anim'))) {
    const name: string = anim.querySelector(':scope > Name')?.textContent?.trim() ?? '';
    if (name === '') continue;
    const number = (tag: string): number => Number.parseInt(anim.querySelector(`:scope > ${tag}`)?.textContent ?? '0', 10);
    const copyOf: string | undefined = anim.querySelector(':scope > CopyOf')?.textContent?.trim();
    entries.set(name, {
      name, copyOf, width: number('FrameWidth'), height: number('FrameHeight'),
      ticks: Array.from(anim.querySelectorAll(':scope > Durations > Duration')).map((duration: Element): number => Number.parseInt(duration.textContent ?? '0', 10))
    });
  }
  return entries;
}

// Follows CopyOf; undefined when the animation is not listed at all.
export function resolveAnimation(entries: Map<string, PmdEntry>, name: string): PmdEntry | undefined {
  const seen: Set<string> = new Set<string>();
  let current: string = name;
  for (;;) {
    if (seen.has(current)) throw new Error(`AnimData.xml: CopyOf cycle at ${current}.`);
    seen.add(current);
    const entry: PmdEntry | undefined = entries.get(current);
    if (!entry) {
      if (current === name) return undefined;
      throw new Error(`AnimData.xml: ${name} copies ${current}, which is not listed.`);
    }
    if (entry.copyOf === undefined) return entry;
    current = entry.copyOf;
  }
}

// Shock plays one row per direction and Tumble moves across its frames; a smaller sheet draws blank frames or NaN offsets.
export function workSheetFits(requested: string, entry: PmdEntry, sheetWidth: number, sheetHeight: number): boolean {
  // A frame size that is not positive is reported by measureAnimation.
  if (entry.width <= 0 || entry.height <= 0) return true;
  if (requested === 'Shock') return Math.floor(sheetHeight / entry.height) >= SHOCK_DIRECTIONS;
  return Math.floor(sheetWidth / entry.width) >= 2;
}

// Same rules as tools/bundle-sprites.py: Walk and TumbleBack use row 2, the rest row 0; durations are 1/60 s ticks.
export function measureAnimation(requested: string, entry: PmdEntry, sheetWidth: number, sheetHeight: number, rgba: ArrayLike<number>): PmdBuilt {
  const { width, height, ticks }: PmdEntry = entry;
  const label: string = `${entry.name}-Anim.png (${requested})`;
  if (width <= 0 || height <= 0 || sheetWidth % width !== 0 || sheetHeight % height !== 0) {
    throw new Error(`${label}: the ${sheetWidth}×${sheetHeight} px sheet does not match the ${width}×${height} frame size in AnimData.xml.`);
  }
  const columns: number = sheetWidth / width;
  const rows: number = sheetHeight / height;
  if (columns !== ticks.length || ticks.length === 0 || ticks.some((tick: number): boolean => !(tick > 0))) {
    throw new Error(`${label}: the sheet has ${columns} columns but AnimData.xml lists ${ticks.length} durations.`);
  }
  const row: number = Math.min(requested === 'Walk' || requested === 'TumbleBack' ? 2 : 0, rows - 1);
  let bounds: Bounds = opaqueBounds(rgba, sheetWidth, { width, height, row }, label);
  if (PMD_WORK.includes(requested)) {
    const all: Bounds[] = Array.from({ length: rows }, (_: unknown, direction: number): Bounds =>
      opaqueBounds(rgba, sheetWidth, { width, height, row: direction }, `${label} direction ${direction}`));
    bounds = {
      left: Math.min(...all.map((item: Bounds): number => item.left)), top: Math.min(...all.map((item: Bounds): number => item.top)),
      right: Math.max(...all.map((item: Bounds): number => item.right)), bottom: Math.max(...all.map((item: Bounds): number => item.bottom))
    };
  }
  return {
    bounds,
    geometry: { width, height, columns, row, bottomOffset: height - bounds.bottom, durations: ticks.map((tick: number): number => tick * 1000 / 60) }
  };
}

// Idle hover adjustment, one scale for the sprite, and per-sheet scales for the work sheets.
export function finishPmd(built: Record<string, PmdBuilt>): number {
  const { walk, idle, sleep }: Record<string, PmdBuilt> = built;
  idle.geometry.bottomOffset = Math.min(idle.geometry.bottomOffset, Math.floor((idle.geometry.height - walk.geometry.height) / 2) + walk.geometry.bottomOffset);
  const measured = (item: PmdBuilt): Measured => ({ animation: item.geometry, bounds: item.bounds, bottomOffset: item.geometry.bottomOffset });
  const scale: number = autoScale(measured(walk), measured(idle), measured(sleep));
  for (const name of ['shock', 'tumble', 'tumbleback']) {
    const item: PmdBuilt | undefined = built[name];
    if (!item) continue;
    const { geometry, bounds }: PmdBuilt = item;
    geometry.scale = Math.min(scale, 88 / (2 * Math.max(geometry.width / 2 - bounds.left, bounds.right - geometry.width / 2)), 50 / (bounds.bottom - bounds.top));
    if (name === 'shock') continue;
    geometry.rotatedBottomOffsets = [(geometry.height + geometry.width) / 2 - bounds.right, (geometry.height - geometry.width) / 2 + bounds.left];
  }
  return scale;
}
