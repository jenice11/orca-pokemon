import { POKEMON, type Pokemon } from './sprites.ts';

export function findCharacter(id: unknown): Pokemon | undefined {
  return POKEMON.find((pokemon: Pokemon): boolean => pokemon.id === id);
}

// Walk, Shock and Tumble buttons need all three work sheets.
export function hasWorkChoices(pokemon: Pokemon): boolean {
  const animations: Pokemon['animations'] = pokemon.animations;
  return animations.shock !== undefined && animations.tumble !== undefined && animations.tumbleback !== undefined;
}
