import { opaqueBounds, type Bounds } from './pack.ts';
import type { SpriteAnimation } from './sprites.ts';
import { decodeSheet } from './user-sprites.ts';

export function element<T extends HTMLElement>(id: string): T {
  const node: HTMLElement | null = document.getElementById(id);
  if (!node) throw new Error(`Missing panel element: ${id}`);
  return node as T;
}

const measured: Map<string, Promise<Bounds>> = new Map<string, Promise<Bounds>>();

// The opaque pixels of the animation's first frame, read from the sheet once.
function measure(animation: Pick<SpriteAnimation, 'path' | 'width' | 'height' | 'row'>): Promise<Bounds> {
  const key: string = `${animation.path}#${animation.row}`;
  if (!measured.has(key)) {
    measured.set(key, fetch(animation.path).then((response: Response): Promise<Blob> => response.blob()).then(decodeSheet)
      .then((image: ImageData): Bounds => opaqueBounds(image.data, image.width, animation, 'Thumbnail', true)));
  }
  return measured.get(key)!;
}

// First frame of an animation, pixelated and centred in a square box of `size` px.
// Only the opaque pixels of that frame are shown, so empty space in it does not push the sprite off centre. Pass `bounds` when they are already known.
// Without them the whole frame shows until the sheet is measured, and stays whole if it cannot be read.
export function createThumb(animation: Pick<SpriteAnimation, 'path' | 'width' | 'height' | 'columns' | 'row'>, size: number, bounds?: Bounds): HTMLSpanElement {
  const thumb: HTMLSpanElement = document.createElement('span');
  thumb.className = 'sprite-thumb';
  thumb.style.backgroundImage = `url("${animation.path}")`;
  const show = (shown: Bounds): void => {
    const shownWidth: number = shown.right - shown.left;
    const shownHeight: number = shown.bottom - shown.top;
    const fit: number = Math.min(size / shownWidth, size / shownHeight);
    const zoom: number = fit >= 1 ? Math.floor(fit) : fit;
    thumb.style.width = `${shownWidth * zoom}px`;
    thumb.style.height = `${shownHeight * zoom}px`;
    thumb.style.backgroundSize = `${animation.width * animation.columns * zoom}px auto`;
    thumb.style.backgroundPosition = `${-shown.left * zoom}px ${-(animation.row * animation.height + shown.top) * zoom}px`;
  };
  show(bounds ?? { left: 0, top: 0, right: animation.width, bottom: animation.height });
  if (!bounds) void measure(animation).then(show, (): void => {});
  const box: HTMLSpanElement = document.createElement('span');
  box.className = 'sprite-thumb-box';
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.setAttribute('aria-hidden', 'true');
  box.append(thumb);
  return box;
}
