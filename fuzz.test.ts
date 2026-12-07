import assert from 'node:assert/strict';
import test from 'node:test';
import { agentKey, parseAgentDefaults } from './panel/agent-default.ts';
import { checkSheet, parsePack, readPngSize, MAX_SHEET_SIDE, PACK_ANIMATIONS, type PackAnimation, type PackManifest } from './panel/pack.ts';
import { compactSettings, parseSettings, SPEEDS, STATES, type SpriteSettings } from './panel/sprite-settings.ts';
import { openZip, sniffArchive, type SpriteFile } from './panel/zip.ts';
import { realZip } from './test/real-zip.ts';
import { makeZip } from './test/zip-fixture.ts';

// Set FUZZ_SEED to replay a failure; the failing seed and run number are in the error message.
const SEED: number = process.env.FUZZ_SEED === undefined ? Math.floor(Math.random() * 2 ** 32) : Number(process.env.FUZZ_SEED);
const RUN_LIMIT_MS: number = 2000;

type Random = () => number;

class Hang extends Error {}

function mulberry32(seed: number): Random {
  let state: number = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed: number = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function fuzz(name: string, runs: number, body: (random: Random) => void | Promise<void>): void {
  test(`fuzz: ${name}`, async (): Promise<void> => {
    const random: Random = mulberry32(SEED);
    for (let run: number = 0; run < runs; run++) {
      try {
        await body(random);
      } catch (error: unknown) {
        throw new Error(`FUZZ_SEED=${SEED} run ${run}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
  });
}

const int = (random: Random, below: number): number => Math.floor(random() * below);
const pick = <T>(random: Random, items: readonly T[]): T => items[int(random, items.length)];
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

function randomBytes(random: Random, length: number): Uint8Array {
  return Uint8Array.from({ length }, (): number => int(random, 256));
}

// Edits are biased to the start and the end of the data, where headers and directories live.
function position(random: Random, length: number): number {
  const area: number = int(random, 3);
  if (area === 0) return int(random, Math.max(1, length));
  if (area === 1) return Math.min(length - 1, int(random, 100));
  return Math.max(0, length - 1 - int(random, Math.min(length, 120)));
}

function mutateBytes(random: Random, source: Uint8Array): Uint8Array {
  let bytes: Uint8Array = Uint8Array.from(source);
  const edits: number = 1 + int(random, 4);
  for (let edit: number = 0; edit < edits && bytes.length > 0; edit++) {
    const at: number = position(random, bytes.length);
    switch (int(random, 6)) {
      case 0:
        bytes[at] = int(random, 256);
        break;
      case 1:
        bytes = bytes.slice(0, int(random, bytes.length + 1));
        break;
      case 2:
        bytes = Uint8Array.from([...bytes.slice(0, at), ...randomBytes(random, 1 + int(random, 8)), ...bytes.slice(at)]);
        break;
      case 3:
        bytes = Uint8Array.from([...bytes.slice(0, at), ...bytes.slice(at + 1 + int(random, 16))]);
        break;
      case 4: {
        if (bytes.length < 4) break;
        const word: number = pick(random, [0, 0xffffffff, 0xffff, 0x7fffffff, int(random, 2 ** 32)]);
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(Math.min(at, bytes.length - 4), word, true);
        break;
      }
      default:
        bytes = Uint8Array.from([...bytes, ...bytes.slice(at, at + int(random, 64))]);
    }
  }
  return bytes;
}

// The reader must finish in time and either succeed or fail with an Error.
async function settles(work: () => Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit: Promise<never> = new Promise<never>((_: unknown, reject: (reason: Error) => void): void => {
    timer = setTimeout((): void => reject(new Hang(`still running after ${RUN_LIMIT_MS} ms`)), RUN_LIMIT_MS);
  });
  try {
    await Promise.race([work(), limit]);
    return true;
  } catch (error: unknown) {
    if (error instanceof Hang) throw error;
    assert.ok(error instanceof Error, `rejected with a non-Error: ${String(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function settlesSync(work: () => unknown): boolean {
  try {
    work();
    return true;
  } catch (error: unknown) {
    assert.ok(error instanceof Error, `threw a non-Error: ${String(error)}`);
    return false;
  }
}

const zipSources: Uint8Array[] = [
  realZip(),
  await makeZip([
    { name: 'Pack/pack.json', data: text('{"name":"x"}'), method: 8 },
    { name: 'Pack/walk.png', data: randomBytes(mulberry32(1), 600), method: 8 },
    { name: 'Pack/idle.png', data: text('idle'), method: 0 },
    { name: 'Pack/Extra/', data: new Uint8Array(0) },
    { name: '__MACOSX/Pack/._pack.json', data: text('x'), method: 0 }
  ]),
  await makeZip([{ name: '0025/AnimData.xml', data: text('<AnimData/>'), method: 8 }, { name: '0025/Walk-Anim.png', data: text('walk'), method: 8 }])
];

fuzz('openZip and reading every entry never hang and only fail with an Error', 1500, async (random: Random): Promise<void> => {
  const bytes: Uint8Array = random() < 0.1 ? randomBytes(random, int(random, 200)) : mutateBytes(random, pick(random, zipSources));
  await settles(async (): Promise<void> => {
    const files: SpriteFile[] = await openZip(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    for (const file of files) {
      const buffer: ArrayBuffer = await file.arrayBuffer();
      assert.equal(buffer.byteLength, file.size, `${file.name}: read ${buffer.byteLength} bytes, listed ${file.size}`);
      await file.text();
    }
  });
});

const baseFiles: SpriteFile[] = await openZip(new Blob([realZip()]));
const basePack: string = await baseFiles.find((file: SpriteFile): boolean => file.name === 'pack.json')!.text();
const basePng: Uint8Array = new Uint8Array(await baseFiles.find((file: SpriteFile): boolean => file.name === 'walk.png')!.arrayBuffer());
const baseManifest: PackManifest = parsePack(basePack);

function randomJson(random: Random, depth: number): unknown {
  const kinds: number = depth > 2 ? 6 : 8;
  switch (int(random, kinds)) {
    case 0: return null;
    case 1: return random() < 0.5;
    case 2: return pick(random, [0, 1, -1, 0.5, 1.5, 2, 32, 1e9, 1e308, -0, 2 ** 53]);
    case 3: return pick(random, ['', 'walk', 'idle', 'sleep', 'shock', 'hop', 'big jump', '../x', 'a/b', 'x'.repeat(25), 'x'.repeat(5000), '__proto__', 'constructor', 'walk.png', '\u0000']);
    case 4: return [];
    case 5: return {};
    case 6: return Array.from({ length: int(random, 4) }, (): unknown => randomJson(random, depth + 1));
    default: return Object.fromEntries(Array.from({ length: int(random, 5) }, (): [string, unknown] => [
      pick(random, ['speed', 'work', 'blocked', 'waiting', 'done', 'idle', '__proto__', 'toString', 'name', 'scale', 'animations', 'file', 'width', 'height', 'columns', 'row', 'durations', 'a']),
      randomJson(random, depth + 1)
    ]));
  }
}

// Replaces one random value inside the valid manifest with random JSON.
function mutateManifest(random: Random): string {
  const manifest: Record<string, unknown> = JSON.parse(basePack);
  let node: Record<string, unknown> = manifest;
  for (let step: number = int(random, 3); step > 0; step--) {
    const child: unknown = node[pick(random, Object.keys(node))];
    if (typeof child !== 'object' || child === null || Array.isArray(child)) break;
    node = child as Record<string, unknown>;
  }
  const key: string = random() < 0.8 ? pick(random, Object.keys(node)) : pick(random, ['scale', 'extra', 'Hop', 'shock', '__proto__']);
  if (random() < 0.15) delete node[key];
  else node[key] = randomJson(random, 0);
  return JSON.stringify(manifest);
}

function mutateText(random: Random, source: string): string {
  return new TextDecoder().decode(mutateBytes(random, text(source)));
}

function assertValidManifest(manifest: PackManifest): void {
  assert.equal(typeof manifest.name, 'string');
  for (const name of Object.keys(manifest.animations)) {
    const animation: PackAnimation = manifest.animations[name];
    assert.equal(typeof animation.file, 'string', `${name}.file`);
    for (const field of ['width', 'height', 'columns'] as const) {
      assert.ok(Number.isInteger(animation[field]) && animation[field] >= 1, `${name}.${field} is ${animation[field]}`);
    }
    assert.ok(Number.isInteger(animation.row) && animation.row >= 0, `${name}.row is ${animation.row}`);
    assert.ok(animation.durations.length >= 1 && animation.durations.every((duration: number): boolean => Number.isFinite(duration) && duration > 0), `${name}.durations`);
  }
  for (const name of PACK_ANIMATIONS) assert.ok(manifest.animations[name], `${name} is missing`);
}

fuzz('parsePack returns a valid manifest or throws an Error', 1500, (random: Random): void => {
  const source: string = random() < 0.5 ? mutateManifest(random) : mutateText(random, basePack);
  const start: number = performance.now();
  let manifest: PackManifest | undefined;
  if (settlesSync((): void => { manifest = parsePack(source); })) assertValidManifest(manifest!);
  assert.ok(performance.now() - start < RUN_LIMIT_MS, 'parsePack was too slow');
});

function mutatePng(random: Random): Uint8Array {
  const mode: number = int(random, 4);
  if (mode === 0) return randomBytes(random, int(random, 80));
  if (mode === 1) return mutateBytes(random, basePng.slice(0, 40));
  if (mode === 2) {
    const header: Uint8Array = basePng.slice(0, 33);
    const view: DataView = new DataView(header.buffer);
    view.setUint32(16, pick(random, [0, 1, 32, 128, MAX_SHEET_SIDE, MAX_SHEET_SIDE + 1, 0xffffffff, int(random, 5000)]));
    view.setUint32(20, pick(random, [0, 1, 32, 32, MAX_SHEET_SIDE, MAX_SHEET_SIDE + 1, 0xffffffff, int(random, 5000)]));
    return header;
  }
  return mutateBytes(random, basePng);
}

fuzz('readPngSize and checkSheet return a size inside the limits or throw an Error', 1500, (random: Random): void => {
  const bytes: Uint8Array = mutatePng(random);
  let size: { width: number; height: number } | undefined;
  if (settlesSync((): void => { size = readPngSize('walk.png', bytes); })) {
    assert.ok(size!.width >= 1 && size!.width <= MAX_SHEET_SIDE && size!.height >= 1 && size!.height <= MAX_SHEET_SIDE, `size ${size!.width}x${size!.height}`);
  }
  settlesSync((): void => { checkSheet(pick(random, ['walk.png', 'idle.png', 'other.png']), bytes, baseManifest); });
});

fuzz('sniffArchive answers a name or nothing for any bytes', 300, async (random: Random): Promise<void> => {
  const bytes: Uint8Array = random() < 0.5 ? randomBytes(random, int(random, 700)) : mutateBytes(random, pick(random, zipSources));
  await settles(async (): Promise<void> => {
    const kind: string | undefined = await sniffArchive(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    assert.ok(kind === undefined || typeof kind === 'string');
  });
});

// An object shaped like saved settings, so most runs reach every field.
function randomSettings(random: Random): unknown {
  if (random() < 0.3) return randomJson(random, 0);
  const object: Record<string, unknown> = {};
  for (const key of ['speed', 'work', 'blocked', 'waiting', 'done', 'idle']) {
    if (random() < 0.6) object[key] = key === 'speed' ? pick(random, [...SPEEDS, 3, 0, -1, 1.25, '2', null]) : randomJson(random, 2);
  }
  return object;
}

fuzz('compactSettings and parseSettings keep only valid values and never throw', 1500, (random: Random): void => {
  const value: unknown = randomSettings(random);
  const settings: SpriteSettings = compactSettings(value);
  const allowed: string[] = ['speed', ...STATES];
  assert.ok(Object.keys(settings).every((key: string): boolean => allowed.includes(key)), `keys ${Object.keys(settings)}`);
  if (settings.speed !== undefined) assert.ok(SPEEDS.includes(settings.speed) && settings.speed !== 1, `speed ${settings.speed}`);
  for (const state of STATES) assert.ok(settings[state] === undefined || typeof settings[state] === 'string', `${state} is not a string`);
  assert.deepEqual(compactSettings(settings), settings, 'compacting twice must change nothing');
  const parsed: Map<string, SpriteSettings> = parseSettings({ a: value, b: randomSettings(random), [pick(random, ['__proto__', 'constructor', 'c'])]: value });
  for (const [id, saved] of parsed) assert.ok(typeof id === 'string' && Object.keys(saved).length > 0, `entry ${id}`);
  parseSettings(value);
});

fuzz('agentKey is stable and parseAgentDefaults keeps only usable entries', 1500, (random: Random): void => {
  const name: string = Array.from({ length: int(random, 12) }, (): string => pick(random, ['a', 'Z', '9', ' ', '-', '!', '小', 'é', '\u0000', '😀', '__proto__'])).join('');
  const key: string = agentKey(name);
  assert.equal(agentKey(key), key, 'cleaning twice must change nothing');
  assert.ok(key === key.trim() && !key.includes('  '), `key "${key}" has stray spaces`);
  const parsed: Map<string, string | number> = parseAgentDefaults(randomSettings(random));
  for (const [id, sprite] of parsed) assert.ok(id !== '' && (typeof sprite === 'string' || Number.isFinite(sprite)), `entry ${id}`);
});
