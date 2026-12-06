import { POKEMON, type SpriteAnimation } from './sprites.ts';

// label is the name the Work menu shows for imported extra animations.
export type CharacterAnimation = SpriteAnimation & { label?: string };

export interface Character {
  id: number | string;
  name: string;
  scale: number;
  animations: { walk: CharacterAnimation; idle: CharacterAnimation; sleep: CharacterAnimation } & Partial<Record<string, CharacterAnimation>>;
}

export interface AnimationChoice {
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

// Every animation the sprite has, by label. Tumble is the Tumble and TumbleBack pair and is stored as "tumbleback".
export function animationChoices(character: Character): AnimationChoice[] {
  const { animations }: Character = character;
  const choices: AnimationChoice[] = [];
  for (const [key, animation] of Object.entries(animations)) {
    if (!animation || key === 'tumble') continue;
    if (key === 'tumbleback') {
      if (animations.tumble) choices.push({ value: 'tumbleback', label: 'Tumble' });
      continue;
    }
    choices.push({ value: key, label: labelOf(key, animation) });
  }
  return choices.sort((a: AnimationChoice, b: AnimationChoice): number => a.label.localeCompare(b.label));
}

// The sheet that a choice plays first. Tumble starts with the Tumble sheet.
export function sheetFor(character: Character, value: string): CharacterAnimation {
  const sheet: CharacterAnimation | undefined = character.animations[value === 'tumbleback' ? 'tumble' : value];
  if (!sheet) throw new Error(`${character.name} has no ${value} animation.`);
  return sheet;
}
