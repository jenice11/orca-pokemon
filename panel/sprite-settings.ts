import { animationChoices, type AnimationChoice, type Character } from './characters.ts';

export const SPEEDS: readonly number[] = [0.5, 0.75, 1, 1.5, 2];
export const SETTINGS_KEY: string = 'sprites.settings';

export type State = 'work' | 'blocked' | 'waiting' | 'done';
export const STATES: readonly State[] = ['work', 'blocked', 'waiting', 'done'];
// Which setting an agent state uses. An unknown state looks like waiting.
export const STATE_OF: Record<'working' | 'blocked' | 'waiting' | 'done' | 'unknown', State> = { working: 'work', blocked: 'blocked', waiting: 'waiting', done: 'done', unknown: 'waiting' };
export const STATE_LABELS: Record<State, string> = { work: 'Work', blocked: 'Blocked', waiting: 'Waiting', done: 'Done' };

const BUILT_IN: Record<Exclude<State, 'work'>, string> = { blocked: 'idle', waiting: 'idle', done: 'sleep' };
const ANIMATION_KEY: RegExp = /^[a-z0-9][a-z0-9 _-]{0,23}$/;

// Only what differs from the built-in defaults is stored.
export interface SpriteSettings {
  speed?: number;
  work?: string;
  blocked?: string;
  waiting?: string;
  done?: string;
}

// Sprite id to its settings, for imported sprites only.
let saved: Map<string, SpriteSettings> = new Map<string, SpriteSettings>();

// Keeps valid values that differ from the built-in defaults. An empty result means "all defaults".
// A saved "idle" from an earlier version is read as the Blocked and Waiting animation.
export function compactSettings(value: unknown): SpriteSettings {
  const settings: SpriteSettings = {};
  if (typeof value !== 'object' || value === null) return settings;
  const { speed, work, blocked, waiting, done, idle }: Record<string, unknown> = value as Record<string, unknown>;
  const key = (candidate: unknown, builtIn: string): string | undefined =>
    typeof candidate === 'string' && ANIMATION_KEY.test(candidate) && candidate !== builtIn ? candidate : undefined;
  if (typeof speed === 'number' && SPEEDS.includes(speed) && speed !== 1) settings.speed = speed;
  const found: Record<State, string | undefined> = {
    work: key(work, 'shock'),
    blocked: key(blocked ?? idle, BUILT_IN.blocked),
    waiting: key(waiting ?? idle, BUILT_IN.waiting),
    done: key(done, BUILT_IN.done)
  };
  for (const state of STATES) {
    if (found[state] !== undefined) settings[state] = found[state];
  }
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

function has(choices: AnimationChoice[], value: string | undefined): value is string {
  return value !== undefined && choices.some((choice: AnimationChoice): boolean => choice.value === value);
}

// Work plays Shock when the sprite has it, else Walk. The other states have a fixed built-in animation.
export function builtInAnimation(character: Character, state: State): string {
  if (state !== 'work') return BUILT_IN[state];
  return has(animationChoices(character), 'shock') ? 'shock' : 'walk';
}

// What a state plays when the agent has no choice of its own: the sprite's setting, else the built-in one.
export function defaultAnimation(character: Character, state: State): string {
  const own: string | undefined = savedSettings(character)[state];
  return has(animationChoices(character), own) ? own : builtInAnimation(character, state);
}

// The animation an agent plays in a state: its own choice, else the sprite's default.
export function pickAnimation(character: Character, state: State, override: string | undefined): string {
  return has(animationChoices(character), override) ? override : defaultAnimation(character, state);
}

export function resolveSpeed(character: Character): number {
  return savedSettings(character).speed ?? 1;
}
