import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCharacter, hasWorkChoices, resolveRest, resolveWork, restChoices, workChoices, type Character, type WorkChoice } from './panel/characters.ts';
import { POKEMON, type Pokemon, type SpriteAnimation } from './panel/sprites.ts';

test('built-in ids are unique', (): void => {
  assert.equal(new Set(POKEMON.map((pokemon: Pokemon): number => pokemon.id)).size, POKEMON.length);
});

test('findCharacter returns the built-in with that id', (): void => {
  for (const pokemon of POKEMON) assert.equal(findCharacter(pokemon.id), pokemon);
});

test('findCharacter returns undefined for ids it does not know', (): void => {
  for (const id of [0, -1, 9999, '25', null, undefined]) assert.equal(findCharacter(id), undefined);
});

test('only Pikachu has work choices among the built-ins', (): void => {
  const names: string[] = POKEMON.filter(hasWorkChoices).map((pokemon: Pokemon): string => pokemon.name);
  assert.deepEqual(names, ['Pikachu']);
});

function values(character: Character): string[] {
  return workChoices(character).map((choice: WorkChoice): string => choice.value);
}

test('Pikachu offers Walk, Shock and Tumble, stored as walk, shock and tumbleback', (): void => {
  assert.deepEqual(workChoices(findCharacter(25)!), [
    { value: 'walk', label: 'Walk' }, { value: 'shock', label: 'Shock' }, { value: 'tumbleback', label: 'Tumble' }
  ]);
});

test('Tumble needs both sheets, Shock needs only its own', (): void => {
  const pikachu: Character = findCharacter(25)!;
  for (const [name, expected] of [['shock', ['walk', 'tumbleback']], ['tumble', ['walk', 'shock']], ['tumbleback', ['walk', 'shock']]] as const) {
    const animations: Character['animations'] = { ...pikachu.animations };
    delete animations[name];
    assert.deepEqual(values({ ...pikachu, animations }), expected, name);
  }
});

test('a sprite with only the three base sheets has no work choices', (): void => {
  const bulbasaur: Character = findCharacter(1)!;
  assert.deepEqual(values(bulbasaur), ['walk']);
  assert.equal(hasWorkChoices(bulbasaur), false);
});

test('extra animations follow Walk in label order and show their own label', (): void => {
  const bulbasaur: Character = findCharacter(1)!;
  const sheet: SpriteAnimation = bulbasaur.animations.walk;
  const animations: Character['animations'] = {
    ...bulbasaur.animations, swing: sheet, attack: { ...sheet, label: 'Attack' }, 'big jump': { ...sheet, label: 'Big jump' }, idle: bulbasaur.animations.idle
  };
  const choices: WorkChoice[] = workChoices({ ...bulbasaur, animations });
  assert.deepEqual(choices, [
    { value: 'walk', label: 'Walk' }, { value: 'attack', label: 'Attack' }, { value: 'big jump', label: 'Big jump' }, { value: 'swing', label: 'Swing' }
  ]);
  assert.equal(hasWorkChoices({ ...bulbasaur, animations }), true);
});

test('a saved work value the sprite no longer has falls back to Shock, else Walk', (): void => {
  const withShock: WorkChoice[] = workChoices(findCharacter(25)!);
  assert.equal(resolveWork(withShock, 'tumbleback'), 'tumbleback');
  assert.equal(resolveWork(withShock, 'attack'), 'shock');
  const walkOnly: WorkChoice[] = workChoices(findCharacter(1)!);
  assert.equal(resolveWork(walkOnly, 'shock'), 'walk');
  assert.equal(resolveWork(walkOnly, 'tumbleback'), 'walk');
});

test('idle and done choices are the animations that stay in place', (): void => {
  const pikachu: Character = findCharacter(25)!;
  assert.deepEqual(restChoices(pikachu).map((choice: WorkChoice): string => choice.value), ['idle', 'sleep']);
  const bulbasaur: Character = findCharacter(1)!;
  const sheet: SpriteAnimation = bulbasaur.animations.walk;
  const animations: Character['animations'] = { ...bulbasaur.animations, swing: sheet, attack: { ...sheet, label: 'Attack' } };
  assert.deepEqual(restChoices({ ...bulbasaur, animations }), [
    { value: 'attack', label: 'Attack' }, { value: 'idle', label: 'Idle' }, { value: 'sleep', label: 'Sleep' }, { value: 'swing', label: 'Swing' }
  ]);
});

test('resolveRest keeps a known value and otherwise gives the fallback', (): void => {
  const choices: WorkChoice[] = restChoices(findCharacter(25)!);
  assert.equal(resolveRest(choices, 'sleep', 'idle'), 'sleep');
  assert.equal(resolveRest(choices, 'hop', 'idle'), 'idle');
});
