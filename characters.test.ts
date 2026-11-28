import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCharacter, hasWorkChoices, type Character } from './panel/characters.ts';
import { POKEMON, type Pokemon } from './panel/sprites.ts';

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

test('a sheet set missing any work sheet has no work choices', (): void => {
  const pikachu: Character = findCharacter(25)!;
  for (const name of ['shock', 'tumble', 'tumbleback'] as const) {
    const animations: Character['animations'] = { ...pikachu.animations };
    delete animations[name];
    assert.equal(hasWorkChoices({ ...pikachu, animations }), false, name);
  }
});
