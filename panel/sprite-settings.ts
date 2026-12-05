import { restChoices, resolveRest, type Character } from './characters.ts';

export const SPEEDS: readonly number[] = [0.5, 0.75, 1, 1.5, 2];
export const SETTINGS_KEY: string = 'sprites.settings';

const DEFAULT_IDLE: string = 'idle';
const DEFAULT_DONE: string = 'sleep';
const ANIMATION_KEY: RegExp = /^[a-z0-9][a-z0-9 _-]{0,23}$/;

// Only what differs from the defaults is stored.
export interface SpriteSettings {
  speed?: number;
  idle?: string;
  done?: string;
}

export interface ResolvedSettings {
  speed: number;
  idle: string;
  done: string;
}

// Sprite id to its settings, for imported sprites only.
let saved: Map<string, SpriteSettings> = new Map<string, SpriteSettings>();

// Keeps valid values that differ from the defaults. An empty result means "all defaults".
export function compactSettings(value: unknown): SpriteSettings {
  const settings: SpriteSettings = {};
  if (typeof value !== 'object' || value === null) return settings;
  const { speed, idle, done }: Record<string, unknown> = value as Record<string, unknown>;
  if (typeof speed === 'number' && SPEEDS.includes(speed) && speed !== 1) settings.speed = speed;
  if (typeof idle === 'string' && ANIMATION_KEY.test(idle) && idle !== DEFAULT_IDLE) settings.idle = idle;
  if (typeof done === 'string' && ANIMATION_KEY.test(done) && done !== DEFAULT_DONE) settings.done = done;
  return settings;
}

export function parseSettings(raw: unknown): Map<string, SpriteSettings> {
  const parsed: Map<string, SpriteSettings> = new Map<string, SpriteSettings>();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return parsed;
  for (const [id, value] of Object.entries(raw)) {
    const settings: SpriteSettings = compactSettings(value);
    if (Object.keys(settings).length > 0) parsed.set(id, settings);
  }
  return parsed;
}

export function replaceSettings(next: Map<string, SpriteSettings>): void {
  saved = next;
}

export function savedSettings(character: Character): SpriteSettings {
  return saved.get(String(character.id)) ?? {};
}

// The settings a sprite plays with: a saved animation the sprite no longer has gives Idle or Sleep.
export function resolveSettings(character: Character): ResolvedSettings {
  const own: SpriteSettings = savedSettings(character);
  const choices = restChoices(character);
  return {
    speed: own.speed ?? 1,
    idle: resolveRest(choices, own.idle ?? DEFAULT_IDLE, DEFAULT_IDLE),
    done: resolveRest(choices, own.done ?? DEFAULT_DONE, DEFAULT_DONE)
  };
}
