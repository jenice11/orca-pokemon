import assert from 'node:assert/strict';
import test from 'node:test';
import { agentDefaultId, agentKey, dropAgentDefaults, parseAgentDefaults, replaceAgentDefaults } from './panel/agent-default.ts';

test('agentKey ignores case, spacing and punctuation and keeps other scripts', (): void => {
  assert.equal(agentKey('Claude'), 'claude');
  assert.equal(agentKey('  CLAUDE '), 'claude');
  assert.equal(agentKey('Claude-Code!'), 'claude code');
  assert.equal(agentKey('Open   Code'), 'open code');
  assert.equal(agentKey('小智 Agent'), '小智 agent');
});

test('agentKey is empty when the name has no letters or digits', (): void => {
  assert.equal(agentKey(''), '');
  assert.equal(agentKey('  '), '');
  assert.equal(agentKey('!!! --'), '');
});

test('parseAgentDefaults keeps string and finite number ids and drops the rest', (): void => {
  const parsed: Map<string, string | number> = parseAgentDefaults(JSON.parse('{"claude":"pmd-1","codex":3,"a":null,"b":true,"c":{},"d":[],"":"x","__proto__":7}'));
  assert.deepEqual([...parsed], [['claude', 'pmd-1'], ['codex', 3], ['__proto__', 7]]);
  assert.equal(parseAgentDefaults({ a: Infinity }).size, 0);
});

test('parseAgentDefaults reads anything that is not an object as empty', (): void => {
  for (const raw of [null, undefined, 'claude', 5, true, ['claude']]) assert.equal(parseAgentDefaults(raw).size, 0);
});

test('agentDefaultId finds the default by the cleaned agent name', (): void => {
  replaceAgentDefaults(new Map<string, string | number>([['claude code', 'pmd-1']]));
  assert.equal(agentDefaultId(' Claude-CODE '), 'pmd-1');
  assert.equal(agentDefaultId('Codex'), undefined);
  assert.equal(agentDefaultId(''), undefined);
  replaceAgentDefaults(new Map<string, string | number>());
});

test('dropAgentDefaults removes every default that names the sprite and says whether it removed any', (): void => {
  const defaults: Map<string, string | number> = new Map<string, string | number>([['claude', 'user:a'], ['codex', 'user:a'], ['amp', 'user:b'], ['cursor', 3]]);
  assert.equal(dropAgentDefaults(defaults, 'user:a'), true);
  assert.deepEqual([...defaults], [['amp', 'user:b'], ['cursor', 3]]);
  assert.equal(dropAgentDefaults(defaults, 'user:a'), false);
  assert.equal(dropAgentDefaults(defaults, 3), true);
  assert.deepEqual([...defaults], [['amp', 'user:b']]);
});
