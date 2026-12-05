import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finishPmd, measureAnimation, resolveAnimation, workSheetFits, type PmdBuilt, type PmdEntry } from './panel/pmd.ts';

function entry(overrides: Partial<PmdEntry> = {}): PmdEntry {
  return { name: 'Walk', width: 4, height: 4, ticks: [6, 12], ...overrides };
}

function sheet(width: number, height: number, pixels: [number, number][]): Uint8ClampedArray {
  const rgba: Uint8ClampedArray = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of pixels) rgba[(y * width + x) * 4 + 3] = 255;
  return rgba;
}

test('resolveAnimation follows CopyOf, reports unknown names and cycles', (): void => {
  const entries: Map<string, PmdEntry> = new Map<string, PmdEntry>([
    ['Sleep', entry({ name: 'Sleep', copyOf: 'Idle' })], ['Idle', entry({ name: 'Idle' })],
    ['A', entry({ name: 'A', copyOf: 'B' })], ['B', entry({ name: 'B', copyOf: 'A' })], ['Lost', entry({ name: 'Lost', copyOf: 'Nowhere' })]
  ]);
  assert.equal(resolveAnimation(entries, 'Sleep')?.name, 'Idle');
  assert.equal(resolveAnimation(entries, 'Shock'), undefined);
  assert.throws((): unknown => resolveAnimation(entries, 'A'), /CopyOf cycle/);
  assert.throws((): unknown => resolveAnimation(entries, 'Lost'), /Nowhere, which is not listed/);
});

test('Walk is measured on row 2 and idle on row 0, durations come from 1/60 s ticks', (): void => {
  // 2 frames of 4x4, 3 rows: a decoy in row 0, the real pixel in row 2 (frame 0, x=1, y=9).
  const pixels: Uint8ClampedArray = sheet(8, 12, [[0, 0], [1, 9]]);
  const walk: PmdBuilt = measureAnimation('Walk', entry(), 8, 12, pixels);
  assert.deepEqual(walk.bounds, { left: 1, top: 1, right: 2, bottom: 2 });
  assert.equal(walk.geometry.row, 2);
  assert.equal(walk.geometry.bottomOffset, 2);
  assert.deepEqual(walk.geometry.durations, [100, 200]);
  const idle: PmdBuilt = measureAnimation('Idle', entry({ name: 'Idle' }), 8, 12, pixels);
  assert.deepEqual(idle.bounds, { left: 0, top: 0, right: 1, bottom: 1 });
  assert.equal(idle.geometry.row, 0);
  const short: PmdBuilt = measureAnimation('Walk', entry(), 8, 4, sheet(8, 4, [[2, 1]]));
  assert.equal(short.geometry.row, 0, 'A sheet with fewer than 3 rows uses its last row.');
});

test('work sheets are measured over every direction', (): void => {
  const pixels: Uint8ClampedArray = sheet(8, 8, [[1, 1], [6, 6]]);
  const shock: PmdBuilt = measureAnimation('Shock', entry({ name: 'Shock' }), 8, 8, pixels);
  assert.deepEqual(shock.bounds, { left: 1, top: 1, right: 3, bottom: 3 });
});

test('work sheets need 8 Shock rows and 2 Tumble frames', (): void => {
  const frame: PmdEntry = entry({ width: 4, height: 4 });
  assert.equal(workSheetFits('Shock', frame, 4, 32), true);
  assert.equal(workSheetFits('Shock', frame, 4, 28), false);
  assert.equal(workSheetFits('Tumble', frame, 8, 4), true);
  assert.equal(workSheetFits('Tumble', frame, 4, 4), false);
  assert.equal(workSheetFits('TumbleBack', frame, 4, 32), false);
  assert.equal(workSheetFits('Shock', entry({ width: 0 }), 4, 4), true, 'A bad frame size is reported by measureAnimation.');
});

test('measureAnimation rejects sheets that do not match AnimData.xml', (): void => {
  const pixels: Uint8ClampedArray = sheet(8, 4, [[0, 0]]);
  assert.throws((): unknown => measureAnimation('Walk', entry({ width: 3 }), 8, 4, pixels), /does not match the 3×4 frame size/);
  assert.throws((): unknown => measureAnimation('Walk', entry({ ticks: [6] }), 8, 4, pixels), /2 columns but AnimData.xml lists 1 durations/);
  assert.throws((): unknown => measureAnimation('Walk', entry({ ticks: [6, 0] }), 8, 4, pixels), /2 columns but AnimData.xml lists 2 durations/);
  assert.throws((): unknown => measureAnimation('Walk', entry(), 8, 4, sheet(8, 4, [])), /fully transparent/);
});

function built(width: number, height: number, left: number, top: number, right: number, bottom: number): PmdBuilt {
  return { bounds: { left, top, right, bottom }, geometry: { width, height, columns: 1, row: 0, bottomOffset: height - bottom, durations: [100] } };
}

test('finishPmd lowers idle to the walk anchor and scales the work sheets', (): void => {
  const walk: PmdBuilt = built(40, 40, 10, 10, 30, 30);
  const idle: PmdBuilt = built(40, 56, 10, 2, 30, 26);
  const set: Record<string, PmdBuilt> = {
    walk, idle, sleep: built(40, 40, 10, 10, 30, 30),
    shock: built(40, 50, 10, 5, 30, 45), tumble: built(40, 50, 10, 5, 30, 45),
    // Extra sheets: 100 px wide edge to edge gives 88 / (2 * 50) = 0.88; a short narrow one is capped by the 1.3889 sprite scale.
    wide: built(100, 40, 0, 10, 100, 30), small: built(40, 40, 15, 15, 25, 25)
  };
  assert.equal(idle.geometry.bottomOffset, 30);
  const scale: number = finishPmd(set);
  assert.equal(idle.geometry.bottomOffset, 18, 'min(30, floor((56 - 40) / 2) + walk offset 10)');
  assert.equal(scale, 50 / 36, 'idle is 36 px tall after the adjustment, which is the tightest fit');
  assert.equal(set.shock.geometry.scale, 1.25);
  assert.equal(set.shock.geometry.rotatedBottomOffsets, undefined);
  assert.equal(set.tumble.geometry.scale, 1.25);
  assert.deepEqual(set.tumble.geometry.rotatedBottomOffsets, [15, 15]);
  assert.equal(set.wide.geometry.scale, 0.88);
  assert.equal(set.small.geometry.scale, scale);
  assert.equal(set.wide.geometry.rotatedBottomOffsets, undefined, 'extra sheets play in place, they do not tumble');
});
