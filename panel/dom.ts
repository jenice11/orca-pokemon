import type { SpriteAnimation } from './sprites.ts';

export function element<T extends HTMLElement>(id: string): T {
  const node: HTMLElement | null = document.getElementById(id);
  if (!node) throw new Error(`Missing panel element: ${id}`);
  return node as T;
}

// First frame of an animation, pixelated and centred in a square box of `size` px.
export function createThumb(animation: SpriteAnimation, size: number): HTMLSpanElement {
  const fit: number = Math.min(size / animation.width, size / animation.height);
  const zoom: number = fit >= 1 ? Math.floor(fit) : fit;
  const thumb: HTMLSpanElement = document.createElement('span');
  thumb.className = 'sprite-thumb';
  thumb.style.width = `${animation.width * zoom}px`;
  thumb.style.height = `${animation.height * zoom}px`;
  thumb.style.backgroundImage = `url("${animation.path}")`;
  thumb.style.backgroundSize = `${animation.width * animation.columns * zoom}px auto`;
  thumb.style.backgroundPosition = `0 ${-animation.row * animation.height * zoom}px`;
  const box: HTMLSpanElement = document.createElement('span');
  box.className = 'sprite-thumb-box';
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.setAttribute('aria-hidden', 'true');
  box.append(thumb);
  return box;
}
