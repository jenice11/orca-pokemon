import assert from 'node:assert/strict';
import test from 'node:test';
import { findCharacter, type Character } from './panel/characters.ts';
import { compactSettings, parseSettings, replaceSettings, resolveSettings, savedSettings, type SpriteSettings } from './panel/sprite-settings.ts';
import type { SpriteAnimation } from './panel/sprites.ts';

function sprite(id: string, extras: string[]): Character {
  const base: Character = findCharacter(1)!;
  const sheet: SpriteAnimation = base.animations.idle;
  return { ...base, id, animations: { ...base.animations, ...Object.fromEntries(extras.map((name: string): [string, SpriteAnimation] => [name, sheet])) } };
}

test('compactSettings keeps only valid values that differ from the defaults', (): void => {
  assert.deepEqual(compactSettings({ speed: 2, idle: 'hop', done: 'big jump' }), { speed: 2, idle: 'hop', done: 'big jump' });
  assert.deepEqual(compactSettings({ speed: 1, idle: 'idle', done: 'sleep' }), {});
  assert.deepEqual(compactSettings({ speed: 3, idle: 'Hop', done: '../x' }), {}, 'a speed outside the list and names that are not stored keys are dropped');
  assert.deepEqual(compactSettings({ speed: '2', idle: 5, done: null }), {});
  assert.deepEqual(compactSettings({ idle: 'x'.repeat(25) }), {});
  assert.deepEqual(compactSettings(undefined), {});
  assert.deepEqual(compactSettings('speed'), {});
});

test('parseSettings reads the stored object, skipping entries that hold nothing useful', (): void => {
  const parsed: Map<string, SpriteSettings> = parseSettings({ 'user:a': { speed: 0.5 }, 'user:b': { speed: 1 }, 'user:c': 'x', 'user:d': { done: 'hop', junk: 1 } });
  assert.deepEqual([...parsed], [['user:a', { speed: 0.5 }], ['user:d', { done: 'hop' }]]);
  for (const raw of [null, undefined, 5, 'x', [], [{ speed: 2 }]]) assert.equal(parseSettings(raw).size, 0, String(raw));
  const proto: Map<string, SpriteSettings> = parseSettings(JSON.parse('{"__proto__":{"speed":2}}'));
  assert.deepEqual([...proto], [['__proto__', { speed: 2 }]]);
  assert.equal(({} as Record<string, unknown>).speed, undefined, 'the stored key must not reach Object.prototype');
});

test('resolveSettings gives defaults, saved values, and falls back when the animation is gone', (): void => {
  const hop: Character = sprite('user:hop', ['hop']);
  replaceSettings(new Map<string, SpriteSettings>());
  assert.deepEqual(resolveSettings(hop), { speed: 1, idle: 'idle', done: 'sleep' });
  replaceSettings(new Map<string, SpriteSettings>([['user:hop', { speed: 1.5, idle: 'hop', done: 'ghost' }]]));
  assert.deepEqual(savedSettings(hop), { speed: 1.5, idle: 'hop', done: 'ghost' });
  assert.deepEqual(resolveSettings(hop), { speed: 1.5, idle: 'hop', done: 'sleep' }, 'a missing done animation falls back to Sleep');
  assert.deepEqual(resolveSettings(sprite('user:hop', [])), { speed: 1.5, idle: 'idle', done: 'sleep' }, 'a re-import without Hop falls back to Idle');
  assert.deepEqual(resolveSettings(sprite('user:other', ['hop'])), { speed: 1, idle: 'idle', done: 'sleep' }, 'settings belong to one sprite');
  assert.deepEqual(resolveSettings(findCharacter(25)!), { speed: 1, idle: 'idle', done: 'sleep' }, 'built-in sprites use the defaults');
  replaceSettings(new Map<string, SpriteSettings>());
});

test('travelling animations cannot be saved as idle or done', (): void => {
  const pikachu: Character = findCharacter(25)!;
  replaceSettings(new Map<string, SpriteSettings>([['25', { idle: 'shock', done: 'tumbleback' }]]));
  assert.deepEqual(resolveSettings(pikachu), { speed: 1, idle: 'idle', done: 'sleep' });
  replaceSettings(new Map<string, SpriteSettings>());
});
