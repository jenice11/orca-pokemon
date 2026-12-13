import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barColor } from './panel/audio-theme.ts';

test('neutral themes get color rather than gray, with readable light/dark shades', (): void => {
  const dark: string = barColor([230, 230, 230], [120, 120, 120], [10, 10, 10]);
  const light: string = barColor([20, 20, 20], [120, 120, 120], [250, 250, 250]);
  assert.equal(dark, 'hsl(220 78% 65%)');
  assert.equal(light, 'hsl(220 78% 42%)');
});

test('palette follows colored primary, ring, then tinted background', (): void => {
  assert.equal(barColor([0, 200, 0], [0, 0, 255], [10, 10, 10]), 'hsl(120 78% 65%)');
  assert.equal(barColor([128, 128, 128], [200, 0, 200], [10, 10, 10]), 'hsl(300 78% 65%)');
  assert.equal(barColor([128, 128, 128], [100, 100, 100], [10, 30, 30]), 'hsl(180 78% 65%)');
});

test('yellow and green accents darken against light cards instead of washing out', (): void => {
  const yellow: string = barColor([255, 255, 0], [128, 128, 128], [250, 250, 250], [255, 255, 255]);
  const green: string = barColor([0, 255, 0], [128, 128, 128], [250, 250, 250], [255, 255, 255]);
  assert.match(yellow, /^hsl\(60 78% (2[0-9]|3[0-5])%\)$/);
  assert.notEqual(green, 'hsl(120 78% 65%)');
});

test('the bar color stays readable on mid-gray and light/dark cards', (): void => {
  type Rgb = [number, number, number];
  function rgb(color: string): Rgb {
    const parts: RegExpMatchArray = color.match(/^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/)!;
    const hue: number = Number(parts[1]) / 60;
    const saturation: number = Number(parts[2]) / 100;
    const lightness: number = Number(parts[3]) / 100;
    const chroma: number = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const secondary: number = chroma * (1 - Math.abs(hue % 2 - 1));
    const offset: number = lightness - chroma / 2;
    const channels: Rgb = hue < 1 ? [chroma, secondary, 0] : hue < 2 ? [secondary, chroma, 0] :
      hue < 3 ? [0, chroma, secondary] : hue < 4 ? [0, secondary, chroma] :
        hue < 5 ? [secondary, 0, chroma] : [chroma, 0, secondary];
    return channels.map((channel: number): number => 255 * (channel + offset)) as Rgb;
  }
  function luminance(channels: Rgb): number {
    const linear: Rgb = channels.map((channel: number): number => {
      const value: number = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as Rgb;
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }
  for (const gray of [0, 20, 90, 112, 119, 128, 180, 250, 255]) {
    const card: Rgb = [gray, gray, gray];
    const background: number = luminance(card);
    for (let hue: number = 0; hue < 360; hue += 15) {
      const foreground: number = luminance(rgb(barColor(rgb(`hsl(${hue} 90% 50%)`), [128, 128, 128], card, card)));
      const contrast: number = (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
      assert.ok(contrast >= 3, `hue=${hue} card=${gray} contrast=${contrast}`);
    }
  }
});
