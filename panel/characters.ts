import { POKEMON, type SpriteAnimation } from './sprites.ts';

// label is the name the Work menu shows for imported extra animations.
export type CharacterAnimation = SpriteAnimation & { label?: string };

export interface Character {
  id: number | string;
  name: string;
  scale: number;
  animations: { walk: CharacterAnimation; idle: CharacterAnimation; sleep: CharacterAnimation } & Partial<Record<string, CharacterAnimation>>;
}

export interface WorkChoice {
  value: string;
  label: string;
}

// Filled by user-sprites.ts. Built-in ids stay numbers; user ids are "user:<hash>".
export const userCharacters: Character[] = [];

export function allCharacters(): Character[] {
  return [...POKEMON, ...userCharacters];
}

export function findCharacter(id: unknown): Character | undefined {
  return allCharacters().find((character: Character): boolean => character.id === id);
}

function labelOf(key: string, animation: CharacterAnimation): string {
  return animation.label ?? `${key[0].toUpperCase()}${key.slice(1)}`;
}

// Walk first, then every other animation by label except idle and sleep. Tumble is the Tumble and TumbleBack pair and is stored as "tumbleback".
export function workChoices(character: Character): WorkChoice[] {
  const { animations }: Character = character;
  const choices: WorkChoice[] = [];
  for (const [key, animation] of Object.entries(animations)) {
    if (!animation || key === 'walk' || key === 'idle' || key === 'sleep' || key === 'tumble') continue;
    if (key === 'tumbleback') {
      if (animations.tumble) choices.push({ value: 'tumbleback', label: 'Tumble' });
      continue;
    }
    choices.push({ value: key, label: labelOf(key, animation) });
  }
  choices.sort((a: WorkChoice, b: WorkChoice): number => a.label.localeCompare(b.label));
  return [{ value: 'walk', label: 'Walk' }, ...choices];
}

// The Work menu is shown when there is a choice besides Walk.
export function hasWorkChoices(character: Character): boolean {
  return workChoices(character).length > 1;
}

// A saved value the sprite no longer has falls back to Shock, else Walk.
export function resolveWork(choices: WorkChoice[], wanted: string): string {
  if (choices.some((choice: WorkChoice): boolean => choice.value === wanted)) return wanted;
  return choices.some((choice: WorkChoice): boolean => choice.value === 'shock') ? 'shock' : 'walk';
}

// What a sprite may play while it waits or is done: every animation that stays in place, so not Walk, Shock or Tumble.
export function restChoices(character: Character): WorkChoice[] {
  const choices: WorkChoice[] = [];
  for (const [key, animation] of Object.entries(character.animations)) {
    if (!animation || key === 'walk' || key === 'shock' || key === 'tumble' || key === 'tumbleback') continue;
    choices.push({ value: key, label: labelOf(key, animation) });
  }
  return choices.sort((a: WorkChoice, b: WorkChoice): number => a.label.localeCompare(b.label));
}

// A saved value the sprite no longer has gives the fallback.
export function resolveRest(choices: WorkChoice[], wanted: string, fallback: string): string {
  return choices.some((choice: WorkChoice): boolean => choice.value === wanted) ? wanted : fallback;
}
