import assert from 'node:assert/strict';
import test from 'node:test';
import { findCharacter, type Character } from './panel/characters.ts';
import {
  builtInAnimation, compactSettings, defaultAnimation, parseSettings, pickAnimation, replaceSettings, resolveSpeed, savedSettings, type SpriteSettings
} from './panel/sprite-settings.ts';
import type { SpriteAnimation } from './panel/sprites.ts';

function sprite(id: string, extras: string[]): Character {
  const base: Character = findCharacter(1)!;
  const sheet: SpriteAnimation = base.animations.idle;
  return { ...base, id, animations: { ...base.animations, ...Object.fromEntries(extras.map((name: string): [string, SpriteAnimation] => [name, sheet])) } };
}

test('compactSettings keeps only valid values that differ from the built-in defaults', (): void => {
  assert.deepEqual(
    compactSettings({ speed: 2, work: 'walk', blocked: 'hop', waiting: 'sleep', done: 'big jump' }),
    { speed: 2, work: 'walk', blocked: 'hop', waiting: 'sleep', done: 'big jump' }
  );
  assert.deepEqual(compactSettings({ speed: 1, work: 'shock', blocked: 'idle', waiting: 'idle', done: 'sleep' }), {});
  assert.deepEqual(compactSettings({ speed: 3, work: 'Hop', blocked: '../x', waiting: 5, done: null }), {}, 'a speed outside the list and names that are not stored keys are dropped');
  assert.deepEqual(compactSettings({ speed: '2', done: 'x'.repeat(25) }), {});
  assert.deepEqual(compactSettings(undefined), {});
  assert.deepEqual(compactSettings('speed'), {});
});

test('compactSettings reads a saved idle from the earlier version as Blocked and Waiting', (): void => {
  assert.deepEqual(compactSettings({ idle: 'hop', done: 'hop' }), { blocked: 'hop', waiting: 'hop', done: 'hop' });
  assert.deepEqual(compactSettings({ idle: 'hop', blocked: 'sleep' }), { blocked: 'sleep', waiting: 'hop' }, 'a new value wins over the old idle');
  assert.deepEqual(compactSettings({ idle: 'idle' }), {});
});

test('parseSettings reads the stored object, skipping entries that hold nothing useful', (): void => {
  const parsed: Map<string, SpriteSettings> = parseSettings({ 'user:a': { speed: 0.5 }, 'user:b': { speed: 1 }, 'user:c': 'x', 'user:d': { done: 'hop', junk: 1 } });
  assert.deepEqual([...parsed], [['user:a', { speed: 0.5 }], ['user:d', { done: 'hop' }]]);
  for (const raw of [null, undefined, 5, 'x', [], [{ speed: 2 }]]) assert.equal(parseSettings(raw).size, 0, String(raw));
  const proto: Map<string, SpriteSettings> = parseSettings(JSON.parse('{"__proto__":{"speed":2}}'));
  assert.deepEqual([...proto], [['__proto__', { speed: 2 }]]);
  assert.equal(({} as Record<string, unknown>).speed, undefined, 'the stored key must not reach Object.prototype');
});

test('built-in defaults: Work plays Shock when there is one, else Walk; the others are fixed', (): void => {
  assert.equal(builtInAnimation(findCharacter(25)!, 'work'), 'shock');
  assert.equal(builtInAnimation(findCharacter(1)!, 'work'), 'walk');
  assert.deepEqual((['blocked', 'waiting', 'done'] as const).map((state) => builtInAnimation(findCharacter(1)!, state)), ['idle', 'idle', 'sleep']);
});

test('defaultAnimation uses the sprite setting and falls back when the animation is gone', (): void => {
  const hop: Character = sprite('user:hop', ['hop']);
  replaceSettings(new Map<string, SpriteSettings>());
  assert.deepEqual((['work', 'blocked', 'waiting', 'done'] as const).map((state) => defaultAnimation(hop, state)), ['walk', 'idle', 'idle', 'sleep']);
  replaceSettings(new Map<string, SpriteSettings>([['user:hop', { speed: 1.5, work: 'hop', waiting: 'ghost', done: 'hop' }]]));
  assert.deepEqual(savedSettings(hop), { speed: 1.5, work: 'hop', waiting: 'ghost', done: 'hop' });
  assert.deepEqual((['work', 'blocked', 'waiting', 'done'] as const).map((state) => defaultAnimation(hop, state)), ['hop', 'idle', 'idle', 'hop'], 'a missing animation falls back to the built-in one');
  assert.equal(defaultAnimation(sprite('user:hop', []), 'work'), 'walk', 'a re-import without Hop falls back');
  assert.equal(defaultAnimation(sprite('user:other', ['hop']), 'work'), 'walk', 'settings belong to one sprite');
  assert.equal(resolveSpeed(hop), 1.5);
  assert.equal(resolveSpeed(sprite('user:other', [])), 1);
  replaceSettings(new Map<string, SpriteSettings>());
});

test('any animation may be the default of any state, including Shock and Tumble', (): void => {
  const pikachu: Character = findCharacter(25)!;
  replaceSettings(new Map<string, SpriteSettings>([['25', { blocked: 'shock', done: 'tumbleback', work: 'sleep' }]]));
  assert.deepEqual((['work', 'blocked', 'waiting', 'done'] as const).map((state) => defaultAnimation(pikachu, state)), ['sleep', 'shock', 'idle', 'tumbleback']);
  replaceSettings(new Map<string, SpriteSettings>());
});

test('pickAnimation: the agent choice wins, then the sprite default', (): void => {
  const hop: Character = sprite('user:hop', ['hop']);
  replaceSettings(new Map<string, SpriteSettings>([['user:hop', { done: 'hop' }]]));
  assert.equal(pickAnimation(hop, 'done', undefined), 'hop');
  assert.equal(pickAnimation(hop, 'done', 'walk'), 'walk');
  assert.equal(pickAnimation(hop, 'done', 'ghost'), 'hop', 'an agent choice the sprite no longer has is ignored');
  assert.equal(pickAnimation(hop, 'blocked', undefined), 'idle');
  replaceSettings(new Map<string, SpriteSettings>());
});
