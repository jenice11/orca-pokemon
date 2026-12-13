import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('padding, margin and gap sit on the 4px grid', (): void => {
  const css: string = readFileSync(new URL('./panel/style.css', import.meta.url), 'utf8');
  const bad: string[] = [];
  for (const [, property, value] of css.matchAll(/(?:^|[;{\s])((?:padding|margin|gap)(?:-[a-z]+)?)\s*:\s*([^;}]+)/g)) {
    for (const [, amount] of value.matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
      const pixels: number = Math.abs(Number(amount));
      // .actor centres a 90px sprite with margin-left: -45px, so half of an even width stays.
      if (pixels > 2 && pixels % 4 !== 0 && !(property === 'margin-left' && pixels === 45)) bad.push(`${property}: ${value.trim()}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('only the Poké Ball art uses gradients', (): void => {
  const css: string = readFileSync(new URL('./panel/style.css', import.meta.url), 'utf8');
  const rules: string[] = css.split('\n').filter((line: string): boolean => line.includes('gradient'));
  assert.ok(rules.length > 0 && rules.every((line: string): boolean => line.includes('pokeball')), rules.join('\n'));
});

test('text is at least 11px and uses weights 400, 500 or 600', (): void => {
  const css: string = readFileSync(new URL('./panel/style.css', import.meta.url), 'utf8');
  const bad: string[] = [];
  for (const [, size] of css.matchAll(/font(?:-size)?\s*:\s*(?:[a-z]+\s+)*(\d+(?:\.\d+)?)px/g)) {
    if (Number(size) < 11) bad.push(`${size}px text`);
  }
  for (const [, weight] of css.matchAll(/font-weight\s*:\s*([^;}\s]+)/g)) {
    if (!['400', '500', '600'].includes(weight)) bad.push(`weight ${weight}`);
  }
  for (const [, weight] of css.matchAll(/font\s*:\s*(\w+)\s+\d+px/g)) {
    if (!['400', '500', '600'].includes(weight)) bad.push(`weight ${weight}`);
  }
  assert.deepEqual(bad, []);
});
