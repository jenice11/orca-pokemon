import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animationChoices, findCharacter, sheetFor, type AnimationChoice, type Character } from './panel/characters.ts';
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

function values(character: Character): string[] {
  return animationChoices(character).map((choice: AnimationChoice): string => choice.value);
}

test('a sprite with the three base sheets offers Idle, Sleep and Walk', (): void => {
  assert.deepEqual(animationChoices(findCharacter(1)!), [
    { value: 'idle', label: 'Idle' }, { value: 'sleep', label: 'Sleep' }, { value: 'walk', label: 'Walk' }
  ]);
});

test('Pikachu also offers Shock and Tumble, stored as shock and tumbleback', (): void => {
  assert.deepEqual(animationChoices(findCharacter(25)!), [
    { value: 'idle', label: 'Idle' }, { value: 'shock', label: 'Shock' }, { value: 'sleep', label: 'Sleep' },
    { value: 'tumbleback', label: 'Tumble' }, { value: 'walk', label: 'Walk' }
  ]);
});

test('Tumble needs both sheets, Shock needs only its own', (): void => {
  const pikachu: Character = findCharacter(25)!;
  for (const [name, expected] of [
    ['shock', ['idle', 'sleep', 'tumbleback', 'walk']], ['tumble', ['idle', 'shock', 'sleep', 'walk']], ['tumbleback', ['idle', 'shock', 'sleep', 'walk']]
  ] as const) {
    const animations: Character['animations'] = { ...pikachu.animations };
    delete animations[name];
    assert.deepEqual(values({ ...pikachu, animations }), expected, name);
  }
});

test('extra animations are listed by label and show their own label', (): void => {
  const bulbasaur: Character = findCharacter(1)!;
  const sheet: SpriteAnimation = bulbasaur.animations.walk;
  const animations: Character['animations'] = {
    ...bulbasaur.animations, swing: sheet, attack: { ...sheet, label: 'Attack' }, 'big jump': { ...sheet, label: 'Big jump' }
  };
  assert.deepEqual(animationChoices({ ...bulbasaur, animations }), [
    { value: 'attack', label: 'Attack' }, { value: 'big jump', label: 'Big jump' }, { value: 'idle', label: 'Idle' },
    { value: 'sleep', label: 'Sleep' }, { value: 'swing', label: 'Swing' }, { value: 'walk', label: 'Walk' }
  ]);
});

test('sheetFor gives the sheet a choice plays first', (): void => {
  const pikachu: Character = findCharacter(25)!;
  assert.equal(sheetFor(pikachu, 'walk'), pikachu.animations.walk);
  assert.equal(sheetFor(pikachu, 'tumbleback'), pikachu.animations.tumble, 'Tumble starts with the Tumble sheet');
  assert.throws((): unknown => sheetFor(findCharacter(1)!, 'shock'), /has no shock animation/);
});
