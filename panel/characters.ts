import { POKEMON, type Pokemon } from './sprites.ts';

export interface Character extends Omit<Pokemon, 'id'> {
  id: number | string;
}

// Filled by user-sprites.ts. Built-in ids stay numbers; user ids are "user:<hash>".
export const userCharacters: Character[] = [];

export function allCharacters(): Character[] {
  return [...POKEMON, ...userCharacters];
}

export function findCharacter(id: unknown): Character | undefined {
  return allCharacters().find((character: Character): boolean => character.id === id);
}

// Walk, Shock and Tumble buttons need all three work sheets.
export function hasWorkChoices(character: Character): boolean {
  const animations: Character['animations'] = character.animations;
  return animations.shock !== undefined && animations.tumble !== undefined && animations.tumbleback !== undefined;
}
