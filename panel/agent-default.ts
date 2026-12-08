export const AGENT_DEFAULTS_KEY: string = 'sprites.agent-defaults';

// Agent names that differ only in case, spacing or punctuation are one kind of agent.
export function agentKey(agent: string): string {
  return agent.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Agent key to the id of its default sprite. Ids are checked against the loaded sprites when used.
export function parseAgentDefaults(raw: unknown): Map<string, string | number> {
  const parsed: Map<string, string | number> = new Map<string, string | number>();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return parsed;
  for (const [key, id] of Object.entries(raw)) {
    if (key !== '' && (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)))) parsed.set(key, id);
  }
  return parsed;
}

// Removes every default that names the sprite. True when it removed any.
export function dropAgentDefaults(defaults: Map<string, string | number>, id: string | number): boolean {
  const size: number = defaults.size;
  for (const [key, value] of defaults) if (value === id) defaults.delete(key);
  return defaults.size !== size;
}

let saved: Map<string, string | number> = new Map<string, string | number>();

export function replaceAgentDefaults(next: Map<string, string | number>): void {
  saved = next;
}

export function agentDefaultId(agent: string): string | number | undefined {
  return saved.get(agentKey(agent));
}
