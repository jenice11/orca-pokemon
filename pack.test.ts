import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoScale, checkSheet, opaqueBounds, packId, packName, parsePack, sheetNames,
  type Measured, type PackAnimation, type PackManifest
} from './panel/pack.ts';

function animation(overrides: Partial<PackAnimation> = {}): PackAnimation {
  return { file: 'a.png', width: 16, height: 16, columns: 2, row: 0, durations: [100, 100], ...overrides };
}

function manifestText(overrides: Record<string, unknown> = {}, walk: Partial<PackAnimation> = {}): string {
  return JSON.stringify({
    name: ' Mochi ',
    animations: { walk: animation({ file: 'walk.png', ...walk }), idle: animation({ file: 'idle.png' }), sleep: animation({ file: 'idle.png' }) },
    ...overrides
  });
}

function pngHeader(width: number, height: number): Uint8Array {
  const bytes: Uint8Array = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view: DataView = new DataView(bytes.buffer);
  view.setUint32(8, 13);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

test('parsePack accepts a valid pack, trims the name and keeps shared sheets once', (): void => {
  const manifest: PackManifest = parsePack(manifestText());
  assert.equal(manifest.name, 'Mochi');
  assert.equal(manifest.scale, undefined);
  assert.deepEqual(sheetNames(manifest), ['walk.png', 'idle.png']);
  assert.equal(parsePack(manifestText({ scale: 2.5 })).scale, 2.5);
});

test('parsePack rejects bad input with a message that names the field', (): void => {
  const cases: [string, RegExp][] = [
    ['{', /not valid JSON/],
    ['[]', /file must be an object/],
    [manifestText({ extra: 1 }), /unknown key "extra"/],
    [manifestText({ name: '' }), /name must be 1 to 40/],
    [manifestText({ name: 'x'.repeat(41) }), /name must be 1 to 40/],
    [manifestText({ name: 'a\u0007b' }), /control characters/],
    [manifestText({ scale: 0 }), /scale must be a number above 0/],
    [manifestText({ scale: 9 }), /scale must be a number above 0/],
    [manifestText({ animations: { walk: animation(), idle: animation() } }), /animations.sleep is required/],
    [JSON.stringify({ name: 'a', animations: { walk: animation(), idle: animation(), sleep: animation(), shock: animation() } }), /unknown key "shock"/],
    [manifestText({}, { columns: 3 }), /durations must list one time/],
    [manifestText({}, { columns: 0, durations: [] }), /columns must be a whole number from 1 to 64/],
    [manifestText({}, { width: 1.5 }), /width must be a whole number from 1 to 256/],
    [manifestText({}, { row: -1 }), /row must be a whole number from 0 to 63/],
    [manifestText({}, { durations: [100, 0] }), /durations\[1\] must be a number above 0/],
    [manifestText({}, { file: 'dir/walk.png' }), /PNG file name in the same folder/],
    [manifestText({}, { file: '..\\walk.png' }), /PNG file name in the same folder/],
    [manifestText({}, { file: 'walk.gif' }), /PNG file name in the same folder/],
    [manifestText({}, { file: '.walk.png' }), /PNG file name in the same folder/]
  ];
  for (const [source, message] of cases) assert.throws((): PackManifest => parsePack(source), message, source);
});

test('checkSheet reads the PNG header and checks it against the geometry', (): void => {
  const manifest: PackManifest = parsePack(manifestText());
  assert.deepEqual(checkSheet('walk.png', pngHeader(32, 16), manifest), { width: 32, height: 16 });
  assert.throws((): unknown => checkSheet('walk.png', new Uint8Array(40), manifest), /not a PNG/);
  assert.throws((): unknown => checkSheet('walk.png', pngHeader(33, 16), manifest), /needs width × columns = 32 px/);
  assert.throws((): unknown => checkSheet('walk.png', pngHeader(4096, 16), manifest), /each side must be 1 to 2048/);
  const second: PackManifest = parsePack(manifestText({}, { row: 1 }));
  assert.throws((): unknown => checkSheet('walk.png', pngHeader(32, 16), second), /row 1 is below the bottom/);
  assert.equal(checkSheet('walk.png', pngHeader(32, 32), second).height, 32);
});

test('opaqueBounds covers every frame of the chosen row only', (): void => {
  const walk: PackAnimation = animation({ width: 4, height: 4, row: 1 });
  const rgba: Uint8ClampedArray = new Uint8ClampedArray(8 * 8 * 4);
  const paint = (x: number, y: number): void => { rgba[(y * 8 + x) * 4 + 3] = 255; };
  paint(1, 5);
  paint(7, 6);
  paint(0, 0);
  assert.deepEqual(opaqueBounds(rgba, 8, walk, 'walk'), { left: 1, top: 1, right: 4, bottom: 3 });
  assert.throws((): unknown => opaqueBounds(new Uint8ClampedArray(8 * 8 * 4), 8, walk, 'walk'), /walk: row 1 is fully transparent/);
});

function measured(width: number, height: number, left: number, top: number, right: number, bottom: number): Measured {
  return { animation: animation({ width, height }), bounds: { left, top, right, bottom }, bottomOffset: height - bottom };
}

test('autoScale fits about 50 px tall and 88 px wide', (): void => {
  const centered: Measured = measured(40, 40, 10, 10, 30, 30);
  assert.equal(autoScale(centered, centered, centered), 2.5);
  const offCenter: Measured = measured(200, 20, 150, 0, 200, 20);
  assert.equal(autoScale(offCenter, offCenter, offCenter), 0.44);
  const big: Measured = measured(100, 100, 0, 0, 100, 100);
  assert.equal(autoScale(centered, centered, big), 0.5);
});

test('packId depends on the manifest and every sheet byte', async (): Promise<void> => {
  const manifest: PackManifest = parsePack(manifestText());
  const sheets: Uint8Array[] = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
  const id: string = await packId(manifest, sheets);
  assert.match(id, /^user:[0-9a-f]{16}$/);
  assert.equal(await packId(parsePack(manifestText()), [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]), id);
  assert.notEqual(await packId(manifest, [new Uint8Array([1, 2, 3]), new Uint8Array([4, 6])]), id);
  assert.notEqual(await packId(manifest, [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])]), id);
  assert.notEqual(await packId(parsePack(manifestText({ scale: 2 })), sheets), id);
});

test('packName trims and applies the same rule as the manifest name', (): void => {
  assert.equal(packName('  Mochi  '), 'Mochi');
  assert.equal(packName('x'.repeat(40)), 'x'.repeat(40));
  for (const bad of ['', '   ', 'x'.repeat(41), 'a\u0007b']) assert.throws((): string => packName(bad), /Name must be 1 to 40 characters/, bad);
});
