import type { Bounds } from './pack.ts';
import type { SpriteAnimation } from './sprites.ts';

export function element<T extends HTMLElement>(id: string): T {
  const node: HTMLElement | null = document.getElementById(id);
  if (!node) throw new Error(`Missing panel element: ${id}`);
  return node as T;
}

// First frame of an animation, pixelated and centred in a square box of `size` px.
// With bounds (the opaque pixels of the animation) only that part is shown, so empty space in the frame does not push the sprite off centre.
export function createThumb(animation: Pick<SpriteAnimation, 'path' | 'width' | 'height' | 'columns' | 'row'>, size: number, bounds?: Bounds): HTMLSpanElement {
  const shown: Bounds = bounds ?? { left: 0, top: 0, right: animation.width, bottom: animation.height };
  const shownWidth: number = shown.right - shown.left;
  const shownHeight: number = shown.bottom - shown.top;
  const fit: number = Math.min(size / shownWidth, size / shownHeight);
  const zoom: number = fit >= 1 ? Math.floor(fit) : fit;
  const thumb: HTMLSpanElement = document.createElement('span');
  thumb.className = 'sprite-thumb';
  thumb.style.width = `${shownWidth * zoom}px`;
  thumb.style.height = `${shownHeight * zoom}px`;
  thumb.style.backgroundImage = `url("${animation.path}")`;
  thumb.style.backgroundSize = `${animation.width * animation.columns * zoom}px auto`;
  thumb.style.backgroundPosition = `${-shown.left * zoom}px ${-(animation.row * animation.height + shown.top) * zoom}px`;
  const box: HTMLSpanElement = document.createElement('span');
  box.className = 'sprite-thumb-box';
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.setAttribute('aria-hidden', 'true');
  box.append(thumb);
  return box;
}
