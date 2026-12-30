import { autoScale, opaqueBounds, type Measured, type PackAnimation } from '../panel/pack.ts';
import { POKEMON, type Pokemon, type SpriteAnimation } from '../panel/sprites.ts';
import { parseAnimData, resolveAnimation, type PmdEntry } from '../panel/pmd.ts';
import { decodeSheet, inspectSprites, type ImportResult } from '../panel/user-sprites.ts';
import { realZip } from './real-zip.ts';
import { makeZip, type FixtureEntry } from './zip-fixture.ts';

declare const fixture: { calls: { method?: string; params?: { key: string; value?: unknown } }[]; agents: { agent: string; id?: string; paneKey?: string }[] };
declare const orca: { host: { call(method: string, params: unknown): Promise<unknown> } };

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function until(condition: () => boolean): Promise<void> {
  for (let frame: number = 0; frame < 120; frame++) {
    if (condition()) return;
    await new Promise<number>(requestAnimationFrame);
  }
  throw new Error('Browser test did not settle within 120 frames.');
}

function button(id: string): HTMLButtonElement { return document.getElementById(id) as HTMLButtonElement; }
function status(): string { return document.getElementById('sprites-toast-text')!.textContent!; }
function toast(): HTMLElement { return document.getElementById('sprites-toast')!; }
function firstCard(): HTMLElement { return document.querySelector('.agent-card')!; }
function perch(card: Element = firstCard()): HTMLElement { return document.querySelector(`.perch[data-order-key="${(card as HTMLElement).dataset.orderKey}"]`)!; }
function popup(): HTMLElement { return document.getElementById('sprites-popup')!; }
function rows(): HTMLElement[] { return Array.from(document.querySelectorAll<HTMLElement>('#sprites-list li')); }
function rowId(): string[] { return rows().map((row: HTMLElement): string => row.dataset.id!); }
function row(id: string): HTMLElement { return rows().find((candidate: HTMLElement): boolean => candidate.dataset.id === id)!; }
function rowButton(id: string, label: string): HTMLButtonElement {
  return Array.from(row(id).querySelectorAll<HTMLButtonElement>('button')).find((candidate: HTMLButtonElement): boolean => candidate.getAttribute('aria-label')!.startsWith(label))!;
}
function more(id: string): HTMLButtonElement { return row(id).querySelector<HTMLButtonElement>('.sprite-more')!; }
// Presses a sprite's ⋯ button, then the item with this id of the shared menu.
function menuItem(id: string, item: 'menu-rename' | 'menu-customize' | 'menu-delete'): void {
  if (itemMenu().matches(':popover-open')) itemMenu().hidePopover();
  more(id).click();
  button(item).click();
}
function itemMenu(): HTMLElement { return document.getElementById('sprite-menu')!; }
function danger(item: HTMLElement): string { return item.dataset.danger!; }
function cardTitle(): string { return firstCard().querySelector<HTMLElement>('.species-picker')!.title; }
function spriteImage(): string { return getComputedStyle(perch().querySelector('.sprite')!).backgroundImage; }

async function sheet(name: string, width: number, height: number, rows: number[][]): Promise<File> {
  const canvas: HTMLCanvasElement = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context: CanvasRenderingContext2D = canvas.getContext('2d')!;
  context.fillStyle = '#d33';
  // Each entry is [x, y, w, h] repeated in every 16 px frame column.
  for (const [x, y, w, h] of rows) {
    for (let frame: number = 0; frame < width / 16; frame++) context.fillRect(frame * 16 + x, y, w, h);
  }
  const blob: Blob = await new Promise<Blob>((resolve: (value: Blob) => void, reject: (reason: Error) => void): void => {
    canvas.toBlob((result: Blob | null): void => { if (result) resolve(result); else reject(new Error('PNG encode failed.')); }, 'image/png');
  });
  return new File([blob], name, { type: 'image/png' });
}

function manifest(overrides: Record<string, unknown> = {}): File {
  const frame = (file: string, row: number): Record<string, unknown> => ({ file, width: 16, height: 16, columns: 4, row, durations: [100, 100, 100, 100] });
  return new File([JSON.stringify({
    name: 'Test Mon',
    animations: { walk: frame('walk.png', 1), idle: frame('idle.png', 0), sleep: frame('idle.png', 0) },
    ...overrides
  })], 'pack.json', { type: 'application/json' });
}

async function fixtureFiles(): Promise<File[]> {
  // Walk row 0 is a decoy near the top; row 1 is the real row, feet at y=14 of 16.
  return [manifest(), await sheet('walk.png', 64, 32, [[0, 0, 2, 4], [4, 18, 8, 12]]), await sheet('idle.png', 64, 16, [[4, 2, 8, 12]])];
}

// Fixtures are written as loose files; the importer only takes archives, so they are zipped unless wrap is false.
async function asZip(files: File[]): Promise<File> {
  const entries: FixtureEntry[] = await Promise.all(files.map(async (file: File): Promise<FixtureEntry> => ({ name: file.name, data: await bytesOf(file) })));
  return new File([await makeZip(entries)], 'sprite.zip', { type: 'application/zip' });
}

// The same as pressing Import on the untouched animation list.
async function importSprites(files: File[]): Promise<ImportResult> {
  const inspection = await inspectSprites(files);
  const { keys, skipped } = inspection.everything();
  return inspection.finish(keys, skipped);
}

// Sends the zip through the menu. A zip with extra animations stops at the animation list, where this presses Import with everything ticked.
async function importFiles(files: File[], expected: RegExp, wrap: boolean = true): Promise<void> {
  const sent: File[] = wrap && !(files.length === 1 && files[0].name.endsWith('.zip')) ? [await asZip(files)] : files;
  const transfer: DataTransfer = new DataTransfer();
  for (const file of sent) transfer.items.add(file);
  const input: HTMLInputElement = document.getElementById('sprites-import-input') as HTMLInputElement;
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
  await until((): boolean => expected.test(status()) || pageShown('sprites-choose'));
  if (pageShown('sprites-choose')) button('choose-import').click();
  await until((): boolean => expected.test(status()));
}

function openPicker(): void {
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  if (!document.getElementById('battle-menu')!.hidden) button('battle-pokemon').click();
}

async function openSprites(): Promise<void> {
  button('sprites-button').click();
  await until((): boolean => popup().matches(':popover-open'));
}

async function closeSprites(): Promise<void> {
  popup().hidePopover();
  await until((): boolean => !popup().matches(':popover-open'));
}

function editName(id: string): HTMLInputElement {
  menuItem(id, 'menu-rename');
  return row(id).querySelector('input') as HTMLInputElement;
}

function shownName(id: string): string { return row(id).querySelector('.sprite-name')!.textContent!; }

async function saveName(id: string, name: string, expected: RegExp): Promise<void> {
  (row(id).querySelector('input') as HTMLInputElement).value = name;
  rowButton(id, 'Save name').click();
  await until((): boolean => expected.test(status()));
}

async function pickInPicker(search: string): Promise<void> {
  openPicker();
  await pickFromOpenPicker(search);
}

async function pickFromOpenPicker(search: string): Promise<void> {
  const input: HTMLInputElement = document.getElementById('species-search') as HTMLInputElement;
  input.value = search;
  input.dispatchEvent(new Event('input'));
  (document.querySelector('#species-results button') as HTMLButtonElement).click();
  await until((): boolean => !document.querySelector('#species-panel')!.matches(':popover-open'));
}

export async function run(): Promise<string[]> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  check(!document.getElementById('species-import'), 'Import controls must live in the Sprites popup, not the picker.');
  await openSprites();
  check(document.getElementById('sprites-import-input')!.getAttribute('accept') === '.zip,application/zip,application/x-zip-compressed', 'The file dialog must offer zip archives only.');
  const help: HTMLElement = document.getElementById('sprites-help')!;
  const helpToggle: HTMLButtonElement = button('sprites-help-toggle');
  check(!help.matches(':popover-open') && helpToggle.getAttribute('aria-expanded') === 'false', 'The import guide must start closed.');
  check(helpToggle.getBoundingClientRect().left >= document.getElementById('sprites-title')!.getBoundingClientRect().right, 'The info button must sit beside the title.');
  const popupHeight: number = popup().getBoundingClientRect().height;
  helpToggle.click();
  await until((): boolean => helpToggle.getAttribute('aria-expanded') === 'true');
  const helpBox: DOMRect = help.getBoundingClientRect();
  check(help.matches(':popover-open') && popup().matches(':popover-open') && help.querySelectorAll('h3').length === 3 && /Zip one sprite folder/.test(help.textContent!) && /1 MB/.test(help.textContent!), 'The info button must open the import guide and keep the popup open.');
  const toggleBox: DOMRect = helpToggle.getBoundingClientRect();
  check(helpBox.left >= 0 && helpBox.right <= innerWidth && helpBox.top >= 0 && helpBox.bottom <= innerHeight && (helpBox.top >= toggleBox.bottom || helpBox.bottom <= toggleBox.top) && popup().getBoundingClientRect().height === popupHeight, 'The guide must float beside the info button without covering it, stay on screen and not move the list.');
  check(help.scrollHeight <= help.clientHeight + 1, 'The whole guide must be visible without scrolling.');
  helpToggle.click();
  await until((): boolean => helpToggle.getAttribute('aria-expanded') === 'false');
  check(!help.matches(':popover-open'), 'The info button must close the guide again.');
  const box: DOMRect = popup().getBoundingClientRect();
  check(box.left >= 0 && box.top >= 0 && box.right <= innerWidth, 'The Sprites popup must fit inside the panel.');
  check(!document.getElementById('sprites-empty')!.hidden && rows().length === 0, 'With no imports the popup must say so.');
  const files: File[] = await fixtureFiles();
  await importFiles(files, /^Imported Test Mon\.$/);
  check(rows().length === 1, 'The imported character must be listed.');
  const idA: string = rowId()[0];
  check(row(idA).querySelector('.sprite-name')!.getAttribute('title') === 'Frames: walk 4 · idle 4 · sleep 4' && row(idA).querySelector('.sprite-counts') === null, 'Frame counts must be a tooltip on the name, not a line in the row.');
  check((row(idA).querySelector('.sprite-thumb') as HTMLElement).style.backgroundImage.includes('blob:'), 'The thumbnail must use the idle sheet.');
  for (const control of Array.from(popup().querySelectorAll<HTMLButtonElement>('button')).filter((candidate: HTMLButtonElement): boolean => !candidate.closest('[hidden], #sprite-menu'))) {
    const size: DOMRect = control.getBoundingClientRect();
    check((control.textContent!.trim() === '' || control === button('sprites-import')) && Boolean(control.getAttribute('aria-label')) && control.title !== '', `Popup buttons must be icon-only (Import also shows its label) with a name and a tooltip: ${control.outerHTML.slice(0, 80)}`);
    check(size.width >= 24 && size.height >= 24, 'Popup icon buttons must be at least 24 px.');
  }
  check(button('sprites-import').getAttribute('aria-label') === 'Import sprites' && button('sprites-import').textContent!.trim() === 'Import', 'The import button must be named and show its label.');
  check(['menu-rename', 'menu-customize', 'menu-delete'].map((id: string): string => button(id).textContent!.trim()).join() === 'Edit name,Customize,Delete' && !itemMenu().matches(':popover-open'), 'The menu must be closed and its items must be named by their text.');
  check(!document.getElementById('sprites-status'), 'Messages must not be written inside the menu.');
  check(popup().contains(toast()), 'While the menu is open the toast must live inside it, so clicking it cannot close the menu.');
  const shown: DOMRect = toast().getBoundingClientRect();
  check(toast().matches(':popover-open') && toast().getAttribute('role') === 'status' && toast().dataset.error === 'false', 'A success message must open the toast as a status.');
  check(shown.left >= 0 && shown.top >= 0 && shown.right <= innerWidth, 'The toast must fit inside the panel.');
  const corner: DOMRect = button('sprites-toast-close').getBoundingClientRect();
  check(Math.abs(corner.left + corner.width / 2 - shown.right) <= 1.5 && Math.abs(corner.top + corner.height / 2 - shown.top) <= 1.5, `The close button must sit on the top right corner of the toast, half outside (button ${corner.left},${corner.top} ${corner.width}x${corner.height}; toast right ${shown.right}, top ${shown.top}).`);
  check(corner.left >= 0 && corner.top >= 0 && corner.right <= innerWidth && corner.width >= 24 && corner.height >= 24, 'The close button must stay inside the panel and be at least 24 px.');
  const menu: DOMRect = popup().getBoundingClientRect();
  check(shown.bottom <= menu.top + 0.5 && shown.bottom >= menu.top - 16 && Math.abs(shown.right - menu.right) < 1.5, `The toast must sit just above the Sprites menu (toast ${shown.top}-${shown.bottom} x ${shown.right}, menu top ${menu.top} x ${menu.right}).`);
  await importFiles(files, /^Test Mon is already imported\.$/);
  await importFiles(files, /Select one \.zip archive of the sprite folder\. Loose files are not accepted\./, false);
  await importFiles([files[0]], /Loose files are not accepted/, false);
  await importFiles([files[0], files[2]], /Missing walk\.png\. Put every PNG it names in the zip next to pack\.json\./);
  check(toast().matches(':popover-open') && toast().getAttribute('role') === 'alert' && toast().dataset.error === 'true', 'An error must open the toast as an alert.');
  button('sprites-toast-close').click();
  check(!toast().matches(':popover-open'), 'The close button must hide the toast.');
  await importFiles([files[0], new File([new Uint8Array(300 * 1024)], 'walk.png'), files[2]], /walk\.png is 300 KB; each sheet may be at most 256 KB/);
  await importFiles([files[0], files[1], new File([new Uint8Array(100)], 'idle.png')], /idle\.png: not a PNG file/);
  await importFiles([new File(['{'], 'pack.json'), files[1], files[2]], /pack\.json: not valid JSON/);
  await importFiles([manifest({ scale: 3 }), files[1], files[2]], /^Imported Test Mon\.$/);
  check(rows().length === 2, 'A different scale is a different pack with its own entry.');
  const importRight: number = button('sprites-import').getBoundingClientRect().right;
  check(columns('#sprites-list') === 1 && rowId().every((id: string): boolean => near(more(id).getBoundingClientRect().right, importRight)), 'Every ⋯ button must sit on the right edge, under Import, at any panel width.');
  // Rows do nothing when clicked, so they must not light up on hover as if they did.
  const rowHover: CSSStyleRule[] = Array.from(document.styleSheets).flatMap((sheet: CSSStyleSheet): CSSRule[] => Array.from(sheet.cssRules))
    .filter((rule: CSSRule): rule is CSSStyleRule => rule instanceof CSSStyleRule && /#sprites-list li:hover/.test(rule.selectorText));
  check(rowHover.length === 0, 'Sprite rows must not change on hover: only their ⋯ button is clickable.');
  const idB: string = rowId().find((id: string): boolean => id !== idA)!;
  await importFiles(files, /^Test Mon is already imported\.$/);
  check(rows().length === 2, 'Re-importing must not add rows.');

  check(row(idA).querySelector('input') === null && shownName(idA) === 'Test Mon', 'The name must be plain text until Edit is pressed.');
  const discard: HTMLInputElement = editName(idB);
  check(!rowButton(idB, 'Save name').hidden && more(idB).hidden && discard === document.activeElement && !itemMenu().matches(':popover-open'), 'Edit must close the menu and show a focused input and a Save button.');
  discard.value = 'Discard me';
  discard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  check(row(idB).querySelector('input') === null && shownName(idB) === 'Test Mon' && popup().matches(':popover-open') && !more(idB).hidden && document.activeElement === more(idB), 'Escape must cancel the edit, keep the popup open and focus the ⋯ button.');
  check(!/Renamed/.test(status()), 'Nothing is saved before Save is pressed.');
  editName(idA);
  await saveName(idA, '', /Name must be 1 to 40 characters/);
  check(row(idA).querySelector('input') !== null, 'A failed save must keep the edit open.');
  await saveName(idA, '  Renamed Mon  ', /^Renamed to Renamed Mon\.$/);
  check(row(idA).querySelector('input') === null && shownName(idA) === 'Renamed Mon' && rowId()[0] === idA, 'Rename must trim, re-sort and go back to plain text.');
  await closeSprites();

  openPicker();
  const pickerOptions: HTMLElement[] = Array.from(document.querySelectorAll<HTMLElement>('#species-results [role="option"]'));
  check(pickerOptions.length > 0 && pickerOptions.every((option: HTMLElement): boolean => option.querySelector('.sprite-thumb-box[aria-hidden="true"]') !== null), 'Every picker option must show a hidden thumbnail.');
  const importedOption: HTMLElement | undefined = pickerOptions.find((option: HTMLElement): boolean => option.textContent!.startsWith('Renamed Mon'));
  check(importedOption?.querySelector<HTMLElement>('.sprite-thumb')!.style.backgroundImage.includes('blob:') === true, 'An imported sprite must show its own sheet in the picker.');
  await untilCentred(pickerOptions.map((option: HTMLElement): HTMLElement => option.querySelector<HTMLElement>('.sprite-thumb-box')!));
  const pinSearch: HTMLInputElement = document.getElementById('species-search') as HTMLInputElement;
  pinSearch.value = 'Renamed';
  pinSearch.dispatchEvent(new Event('input'));
  (document.querySelector('#species-results .species-pin') as HTMLButtonElement).click();
  await untilDefaults((defaults: Record<string, unknown>): boolean => Object.values(defaults).includes(idA));
  await pickFromOpenPicker('Renamed');
  await until((): boolean => fixture.calls.some((call): boolean => call.method === 'storage.set' && call.params?.value === idA));
  await until((): boolean => spriteImage().includes('blob:'));
  check(cardTitle() === 'Change Pokémon: Renamed Mon', 'The card must show the imported character.');

  await openSprites();
  await untilCentred(rows().map((item: HTMLElement): HTMLElement => item.querySelector<HTMLElement>('.sprite-thumb-box')!));
  // One ⋯ button per sprite opens a menu that stays inside the screen, takes the focus and moves it with the arrow keys.
  more(idA).click();
  await until((): boolean => document.activeElement === button('menu-rename'));
  const menuBox: DOMRect = itemMenu().getBoundingClientRect();
  const moreBox: DOMRect = more(idA).getBoundingClientRect();
  check(itemMenu().matches(':popover-open') && popup().matches(':popover-open') && itemMenu().getAttribute('aria-label') === 'Renamed Mon', 'The ⋯ button must open the menu of that sprite and keep the popup open.');
  check(menuBox.left >= 0 && menuBox.right <= innerWidth && menuBox.top >= 0 && menuBox.bottom <= innerHeight && Math.abs(menuBox.right - moreBox.right) < 1 && (menuBox.top >= moreBox.bottom || menuBox.bottom <= moreBox.top), 'The menu must sit beside its ⋯ button and stay on screen.');
  const press = (key: string): void => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
  press('ArrowDown');
  check(document.activeElement === button('menu-customize'), 'ArrowDown must move to the next item.');
  press('ArrowUp');
  press('ArrowUp');
  check(document.activeElement === button('menu-delete'), 'ArrowUp must wrap to the last item.');
  press('Home');
  check(document.activeElement === button('menu-rename'), 'Home must move to the first item.');
  const remove: HTMLButtonElement = button('menu-delete');
  const removeLabel = (): string => remove.textContent!;
  remove.focus();
  remove.click();
  check(danger(remove) === 'true' && removeLabel() === 'Delete?' && remove.getAttribute('aria-label') === 'Confirm delete Renamed Mon' && /Press Delete again to remove Renamed Mon/.test(status()), 'Delete must ask again.');
  button('menu-rename').focus();
  check(danger(remove) === 'false' && removeLabel() === 'Delete' && !remove.hasAttribute('aria-label'), 'Moving away must cancel the delete.');
  check(rows().length === 2, 'Nothing is deleted before the confirmation.');
  remove.click();
  check(danger(remove) === 'true', 'Delete must ask again after it was cancelled.');
  itemMenu().hidePopover();
  more(idA).click();
  check(danger(remove) === 'false', 'Opening the menu again must cancel the delete.');
  remove.click();
  remove.click();
  check(!itemMenu().matches(':popover-open'), 'Deleting must close the menu.');
  await until((): boolean => /^Deleted Renamed Mon\.$/.test(status()));
  check(rows().length === 1 && rowId()[0] === idB, 'Delete must remove only that pack.');
  check(document.activeElement === button('sprites-import'), 'Focus must move to a control that still exists.');
  await until((): boolean => !spriteImage().includes('blob:') && cardTitle() !== 'Change Pokémon: Renamed Mon');
  check(/^Change Pokémon: /.test(cardTitle()), 'The card must fall back to a default Pokémon.');
  check(Object.keys(await storedDefaults()).length === 0, 'Deleting a sprite must clear the pins that name it.');

  await importFiles(files, /^Imported Test Mon\.$/);
  await until((): boolean => cardTitle() === 'Change Pokémon: Test Mon' && spriteImage().includes('blob:'));
  check(rowId().includes(idA), 'Importing the same files again must restore the same id.');
  check(Object.keys(await storedDefaults()).length === 0, 'Importing a deleted sprite again must not bring its pin back.');

  const input: HTMLInputElement = editName(idB);
  input.value = 'Kept Name';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await until((): boolean => /^Renamed to Kept Name\.$/.test(status()));
  await closeSprites();
  check(!popup().contains(toast()), 'The toast must leave the menu when the menu closes.');
  await importFiles([files[0], files[2]], /Missing walk\.png/);
  check(toast().getBoundingClientRect().bottom <= button('sprites-button').getBoundingClientRect().top + 0.5, 'With the menu closed the toast must sit above the Sprites button.');
  return ['imports, renames, deletes, falls back and restores a user sprite pack'];
}

export async function verifyReload(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await until((): boolean => cardTitle() === 'Change Pokémon: Test Mon' && spriteImage().includes('blob:'));
  await openSprites();
  const names: string[] = rows().map((item: HTMLElement): string => item.querySelector('.sprite-name')!.textContent!).sort();
  check(JSON.stringify(names) === JSON.stringify(['Kept Name', 'Test Mon']), `Imports and renames must survive a reload, got ${JSON.stringify(names)}.`);
  await new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
    const request: IDBOpenDBRequest = indexedDB.deleteDatabase('pokemon-agents.sprites');
    request.onsuccess = (): void => resolve();
    request.onerror = (): void => reject(request.error ?? new Error('Could not delete the test database.'));
  });
  return 'imported sprites survive reload';
}

export async function verifyMeasuredFixture(): Promise<string> {
  const files: File[] = await fixtureFiles();
  const walk: ImageData = await decodeSheet(files[1]);
  const animation: PackAnimation = { file: 'walk.png', width: 16, height: 16, columns: 4, row: 1, durations: [] };
  const bounds = opaqueBounds(walk.data, walk.width, animation, 'walk');
  check(JSON.stringify(bounds) === JSON.stringify({ left: 4, top: 2, right: 12, bottom: 14 }), `Row 1 must be measured, got ${JSON.stringify(bounds)}.`);
  return 'fixture sheet is measured on its chosen row';
}

// The TypeScript port must reproduce what tools/bundle-sprites.py stored for the built-in sprites.
export async function verifyBuiltInMeasurement(): Promise<string> {
  for (const pokemon of POKEMON) {
    const measured: Record<string, Measured> = {};
    for (const name of ['walk', 'idle', 'sleep'] as const) {
      const source: SpriteAnimation = pokemon.animations[name];
      const response: Response = await fetch(source.path.replace('../', '/'));
      const image: ImageData = await decodeSheet(await response.blob());
      const animation: PackAnimation = { file: source.path, width: source.width, height: source.height, columns: source.columns, row: source.row, durations: source.durations };
      const bounds = opaqueBounds(image.data, image.width, animation, `${pokemon.name} ${name}`);
      if (name !== 'idle') {
        check(source.height - bounds.bottom === source.bottomOffset, `${pokemon.name} ${name}: bottomOffset ${source.height - bounds.bottom} must equal ${source.bottomOffset}.`);
      }
      // The Python tool lowers idle with the walk anchor; feed its stored value so only the bounds are under test.
      measured[name] = { animation, bounds, bottomOffset: source.bottomOffset };
    }
    const scale: number = autoScale(measured.walk, measured.idle, measured.sleep);
    check(Math.abs(scale - (pokemon as Pokemon).scale) < 1e-9, `${pokemon.name}: scale ${scale} must equal ${pokemon.scale}.`);
  }
  return 'measurement matches all built-in sprites';
}

const PASCAL: Record<string, string> = { walk: 'Walk', idle: 'Idle', sleep: 'Sleep', shock: 'Shock', tumble: 'Tumble', tumbleback: 'TumbleBack' };

// Rebuilds what a PMD SpriteCollab folder looks like: AnimData.xml plus sheets named after the resolved animation.
async function folderFiles(id: number, requested: string[]): Promise<{ xml: string; files: File[] }> {
  const folder: string = `/assets/${String(id).padStart(4, '0')}`;
  const xml: string = await (await fetch(`${folder}/AnimData.xml`)).text();
  const entries = parseAnimData(xml);
  const sheets: Map<string, File> = new Map<string, File>();
  for (const name of requested) {
    const resolved: string = resolveAnimation(entries, name)!.name;
    if (sheets.has(resolved)) continue;
    sheets.set(resolved, new File([await (await fetch(`${folder}/${name}-Anim.png`)).blob()], `${resolved}-Anim.png`, { type: 'image/png' }));
  }
  return { xml, files: [new File([xml], 'AnimData.xml', { type: 'text/xml' }), ...sheets.values()] };
}

function same(actual: number | undefined, expected: number | undefined): boolean {
  return actual === undefined || expected === undefined ? actual === expected : Math.abs(actual - expected) < 1e-9;
}

function sameList(actual: number[] | undefined, expected: number[] | undefined): boolean {
  return actual === undefined || expected === undefined ? actual === expected : actual.length === expected.length && actual.every((value: number, index: number): boolean => same(value, expected[index]));
}

// The importer must reproduce what tools/bundle-sprites.py stored for every bundled sprite.
export async function verifyPmdMatchesBuiltIns(): Promise<string> {
  for (const pokemon of POKEMON) {
    const keys: string[] = Object.keys(pokemon.animations);
    const { files } = await folderFiles(pokemon.id, keys.map((key: string): string => PASCAL[key]));
    const { character, added, note } = await importSprites([await asZip(files)]);
    check(added, `${pokemon.name}: must be added.`);
    check(JSON.stringify(Object.keys(character.animations).sort()) === JSON.stringify([...keys].sort()), `${pokemon.name}: animation set ${Object.keys(character.animations)} must be ${keys}.`);
    check(same(character.scale, pokemon.scale), `${pokemon.name}: scale ${character.scale} must be ${pokemon.scale}.`);
    check(keys.includes('shock') ? note === 'Rename it in the ⋯ menu.' : /No Work animations/.test(note ?? ''), `${pokemon.name}: unexpected note ${note}.`);
    for (const key of keys as (keyof Pokemon['animations'])[]) {
      const actual: SpriteAnimation = character.animations[key]!;
      const expected: SpriteAnimation = pokemon.animations[key]!;
      for (const field of ['width', 'height', 'columns', 'row', 'bottomOffset'] as const) {
        check(actual[field] === expected[field], `${pokemon.name} ${key}.${field}: ${actual[field]} must be ${expected[field]}.`);
      }
      check(JSON.stringify(actual.durations) === JSON.stringify(expected.durations), `${pokemon.name} ${key}.durations differ.`);
      check(same(actual.scale, expected.scale), `${pokemon.name} ${key}.scale ${actual.scale} must be ${expected.scale}.`);
      check(sameList(actual.rotatedBottomOffsets, expected.rotatedBottomOffsets), `${pokemon.name} ${key}.rotatedBottomOffsets differ.`);
    }
  }
  const again = await folderFiles(25, ['Walk', 'Idle', 'Sleep', 'Shock', 'Tumble', 'TumbleBack']);
  check(!(await importSprites([await asZip(again.files)])).added, 'Importing the same folder again must not add a second copy.');
  await new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
    const request: IDBOpenDBRequest = indexedDB.deleteDatabase('pokemon-agents.sprites');
    request.onsuccess = (): void => resolve();
    request.onerror = (): void => reject(request.error ?? new Error('Could not delete the test database.'));
  });
  return `PMD import reproduces all ${POKEMON.length} bundled sprites`;
}

async function rejects(files: File[], expected: RegExp): Promise<void> {
  try {
    await importSprites([await asZip(files)]);
  } catch (error: unknown) {
    check(error instanceof Error && expected.test(error.message), `Expected ${expected}, got ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  throw new Error(`Expected an error matching ${expected}.`);
}

function xmlFile(source: string): File { return new File([source], 'AnimData.xml', { type: 'text/xml' }); }

function minimalXml(walk: string, idle: string): string {
  const anim = (name: string, extra: string): string => `<Anim><Name>${name}</Name>${extra}</Anim>`;
  const sheet = '<FrameWidth>32</FrameWidth><FrameHeight>40</FrameHeight><Durations><Duration>8</Duration></Durations>';
  return `<AnimData><Anims>${anim('Walk', walk || sheet)}${anim('Idle', idle || sheet)}${anim('Sleep', '<CopyOf>Idle</CopyOf>')}</Anims></AnimData>`;
}

export async function verifyPmdErrors(): Promise<string> {
  const { xml, files } = await folderFiles(25, ['Walk', 'Idle', 'Sleep']);
  const sheets: File[] = files.slice(1);
  await rejects([...files, new File(['{}'], 'pack.json')], /The zip has both pack\.json and AnimData\.xml\. Put only one of them in the zip/);
  await rejects([new File(['x'], 'readme.txt')], /The zip has no pack\.json or AnimData\.xml/);
  await rejects([xmlFile('<AnimData>')], /AnimData\.xml is not valid XML/);
  await rejects([xmlFile(minimalXml('', ''))], /Missing Walk-Anim\.png\. Put the PNG sheets next to AnimData\.xml in the zip/);
  await rejects([xmlFile('<AnimData><Anims><Anim><Name>Walk</Name><FrameWidth>1</FrameWidth></Anim></Anims></AnimData>')], /AnimData\.xml has no Idle animation/);
  await rejects([xmlFile(minimalXml('<CopyOf>Idle</CopyOf>', '<CopyOf>Walk</CopyOf>'))], /CopyOf cycle/);
  await rejects([xmlFile(minimalXml('<CopyOf>Nowhere</CopyOf>', ''))], /Nowhere, which is not listed/);
  await rejects([files[0], ...sheets.filter((file: File): boolean => !file.name.startsWith('Idle'))], /Missing Idle-Anim\.png\. Put the PNG sheets next to AnimData\.xml in the zip/);
  await rejects([xmlFile(xml.replace('<FrameWidth>32</FrameWidth>', '<FrameWidth>33</FrameWidth>')), ...sheets], /does not match the 33×40 frame size/);
  await rejects([xmlFile(xml.replace('<Duration>8</Duration>', '')), ...sheets], /4 columns but AnimData\.xml lists 3 durations/);
  await rejects([files[0], new File([new Uint8Array(300 * 1024)], 'Walk-Anim.png'), ...sheets.slice(1)], /Walk-Anim\.png is 300 KB; each sheet may be at most 256 KB/);
  await rejects([files[0], new File([new Uint8Array(100)], 'Walk-Anim.png'), ...sheets.slice(1)], /Walk-Anim\.png: not a PNG file/);
  return 'PMD import rejects broken folders with clear messages';
}

export async function verifyPmdUi(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  const pikachu = await folderFiles(25, ['Walk', 'Idle', 'Sleep', 'Shock', 'Tumble', 'TumbleBack']);
  await importFiles(pikachu.files, /^Imported PMD sprite\. Rename it in the ⋯ menu\.$/);
  const idPikachu: string = rowId()[0];
  const bulbasaur = await folderFiles(1, ['Walk', 'Idle', 'Sleep']);
  await importFiles(bulbasaur.files, /^Imported PMD sprite\. Rename it in the ⋯ menu\. No Work animations: the zip has no sheets besides Walk, Idle and Sleep\.$/);
  const columns: string = 'Frames: ' + (['walk', 'idle', 'sleep'] as const).map((key: string): string => `${key} ${POKEMON.find((pokemon: Pokemon): boolean => pokemon.id === 25)!.animations[key as 'walk'].columns}`).join(' · ');
  check(rows().length === 2 && row(idPikachu).querySelector('.sprite-name')!.getAttribute('title') === columns, `Both PMD sprites must be listed with ${columns}, got ${rows().length} rows and ${row(idPikachu)?.querySelector('.sprite-name')?.getAttribute('title')}.`);
  editName(idPikachu);
  await saveName(idPikachu, 'Pika PMD', /^Renamed to Pika PMD\.$/);
  await closeSprites();
  await pickInPicker('Pika PMD');
  await until((): boolean => cardTitle() === 'Change Pokémon: Pika PMD' && spriteImage().includes('blob:'));
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(!button('battle-fight').disabled, 'A PMD sprite must have the Animations menu.');
  check(workOptions() === 'idle,shock,sleep,tumbleback,walk', `Pikachu's sheets must give every animation, got ${workOptions()}.`);
  button('battle-pokemon').click();
  await pickFromOpenPicker('PMD sprite');
  await until((): boolean => cardTitle() === 'Change Pokémon: PMD sprite');
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(!button('battle-fight').disabled && workOptions() === 'idle,sleep,walk', `A PMD sprite without extra sheets must list its three base animations, got ${workOptions()}.`);
  await new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
    const request: IDBOpenDBRequest = indexedDB.deleteDatabase('pokemon-agents.sprites');
    request.onsuccess = (): void => resolve();
    request.onerror = (): void => reject(request.error ?? new Error('Could not delete the test database.'));
  });
  return 'PMD sprites import from the menu and the Work menu follows their sheets';
}

// A Shock sheet that is one row tall is skipped; the Tumble pair still gives the sprite a Work menu.
export async function verifyPmdSmallWork(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  const { xml, files } = await folderFiles(25, ['Walk', 'Idle', 'Sleep', 'Shock', 'Tumble', 'TumbleBack']);
  const shockHeight: number = (await decodeSheet(files.find((file: File): boolean => file.name === 'Shock-Anim.png')!)).height;
  const document_: XMLDocument = new DOMParser().parseFromString(xml, 'application/xml');
  for (const anim of Array.from(document_.querySelectorAll('AnimData > Anims > Anim'))) {
    if (anim.querySelector(':scope > Name')!.textContent === 'Shock') anim.querySelector(':scope > FrameHeight')!.textContent = String(shockHeight);
  }
  const small: File[] = [new File([new XMLSerializer().serializeToString(document_)], 'AnimData.xml', { type: 'text/xml' }), ...files.slice(1)];
  await openSprites();
  await importFiles(small, /^Imported PMD sprite\. Rename it in the ⋯ menu\. 1 extra animation skipped\.$/);
  await closeSprites();
  await pickInPicker('PMD sprite');
  await until((): boolean => cardTitle() === 'Change Pokémon: PMD sprite');
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(!button('battle-fight').disabled && workOptions() === 'idle,sleep,tumbleback,walk', `A Shock sheet with fewer than 8 rows must not be offered, got ${workOptions()}.`);
  await deleteDatabase();
  return 'a too small Shock sheet is skipped and the rest of the sprite imports';
}

// Opens the Animations page and lists the values of its animation list.
function workOptions(): string {
  if (document.getElementById('battle-animations')!.hidden) button('battle-fight').click();
  return Array.from(document.querySelectorAll<HTMLButtonElement>('#anim-list button')).map((option: HTMLButtonElement): string => option.dataset.value!).join();
}

function chooseWork(value: string): void {
  Array.from(document.querySelectorAll<HTMLButtonElement>('#anim-list button')).find((option: HTMLButtonElement): boolean => option.dataset.value === value)!.click();
}

function addAnim(document_: XMLDocument, name: string, entry?: PmdEntry, copyOf?: string): void {
  const anim: Element = document_.createElement('Anim');
  const add = (tag: string, text: string): void => {
    const node: Element = document_.createElement(tag);
    node.textContent = text;
    anim.append(node);
  };
  add('Name', name);
  if (copyOf) add('CopyOf', copyOf);
  else {
    add('FrameWidth', String(entry!.width));
    add('FrameHeight', String(entry!.height));
    const durations: Element = document_.createElement('Durations');
    for (const tick of entry!.ticks) {
      const duration: Element = document_.createElement('Duration');
      duration.textContent = String(tick);
      durations.append(duration);
    }
    anim.append(durations);
  }
  document_.querySelector('AnimData > Anims')!.append(anim);
}

// Pikachu's real work sheets plus a made-up folder of extras: Hop (Bulbasaur's idle sheet), Strike (an alias of Hop),
// Huge (over the sheet limit) and Broken (not a PNG). Strike also gets a sheet, so only the CopyOf rule can hide it.
async function extraFiles(): Promise<File[]> {
  const { xml, files } = await folderFiles(25, ['Walk', 'Idle', 'Sleep', 'Shock', 'Tumble', 'TumbleBack']);
  const donor: PmdEntry = resolveAnimation(parseAnimData(await (await fetch('/assets/0001/AnimData.xml')).text()), 'Idle')!;
  const document_: XMLDocument = new DOMParser().parseFromString(xml, 'application/xml');
  addAnim(document_, 'Hop', donor);
  addAnim(document_, 'Strike', undefined, 'Hop');
  addAnim(document_, 'Huge', donor);
  addAnim(document_, 'Broken', donor);
  return [
    new File([new XMLSerializer().serializeToString(document_)], 'AnimData.xml', { type: 'text/xml' }), ...files.slice(1),
    new File([await (await fetch('/assets/0001/Idle-Anim.png')).blob()], 'Hop-Anim.png', { type: 'image/png' }),
    new File([await (await fetch('/assets/0001/Idle-Anim.png')).blob()], 'Strike-Anim.png', { type: 'image/png' }),
    new File([new Uint8Array(300 * 1024)], 'Huge-Anim.png', { type: 'image/png' }),
    new File([new Uint8Array(100)], 'Broken-Anim.png', { type: 'image/png' })
  ];
}

export async function prepareExtras(): Promise<void> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  await importFiles(await extraFiles(), /^Imported PMD sprite\. Rename it in the ⋯ menu\. 2 extra animations skipped\.$/);
  await closeSprites();
  await pickInPicker('PMD sprite');
  await until((): boolean => cardTitle() === 'Change Pokémon: PMD sprite' && spriteImage().includes('blob:'));
  const sprite: HTMLElement = perch().querySelector('.sprite')!;
  const before: string = spriteImage();
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(workOptions() === 'hop,idle,shock,sleep,tumbleback,walk', `Hop, Shock and Tumble must be listed, with no Strike alias, Huge or Broken, got ${workOptions()}.`);
  chooseWork('hop');
  await until((): boolean => spriteImage() !== before);
  check(spriteImage().includes('blob:') && sprite.dataset.turning === 'false' && sprite.dataset.tumbling === 'false', 'Hop must loop in place, without Shock turning or Tumble travel.');
  check(fixture.calls.some((call): boolean => call.method === 'storage.set' && call.params!.key.endsWith('.work') && call.params!.value === 'hop'), 'The Hop choice must be saved as "hop".');
}

export async function verifyExtrasReload(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await until((): boolean => cardTitle() === 'Change Pokémon: PMD sprite' && spriteImage().includes('blob:'));
  const sprite: HTMLElement = perch().querySelector('.sprite')!;
  check(sprite.dataset.turning === 'false' && sprite.dataset.tumbling === 'false', 'The saved Hop choice must survive a reload.');
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  workOptions();
  check(document.querySelector<HTMLElement>('#anim-list [aria-selected="true"]')!.dataset.value === 'hop', 'The Animations page must show the saved Hop choice after a reload.');
  await deleteDatabase();
  return 'a PMD zip with extra sheets offers them in the Work menu and keeps the choice';
}

function doneCard(): HTMLElement { return document.querySelector('.agent-card[data-state="done"]')!; }
function doneImage(): string { return getComputedStyle(perch(doneCard()).querySelector('.sprite')!).backgroundImage; }
function doneDuration(): number { return Number(perch(doneCard()).querySelector('.sprite')!.getAnimations()[0].effect!.getComputedTiming().duration); }
function field(id: string): HTMLSelectElement { return document.getElementById(id) as HTMLSelectElement; }
function options(id: string): string { return Array.from(field(id).options).map((option: HTMLOptionElement): string => option.value).join(); }
function choose(id: string, value: string): void {
  field(id).value = value;
  field(id).dispatchEvent(new Event('change', { bubbles: true }));
}
function savedSettings(): unknown {
  const sets = fixture.calls.filter((call): boolean => call.method === 'storage.set' && call.params!.key === 'sprites.settings');
  return sets[sets.length - 1]?.params!.value;
}

// The Customize page: Speed, Idle and Done animation are saved per sprite and used by every card that shows the sprite.
export async function prepareCustomize(): Promise<void> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  await importFiles(await extraFiles(), /^Imported PMD sprite\./);
  await closeSprites();
  (doneCard().querySelector('.species-picker') as HTMLButtonElement).click();
  button('battle-pokemon').click();
  await pickFromOpenPicker('PMD sprite');
  await until((): boolean => doneImage().includes('blob:'));
  const resting: string = doneImage();
  await openSprites();
  const id: string = rowId()[0];
  check(more(id).getAttribute('aria-label') === 'Actions for PMD sprite', 'Each sprite row must have a named ⋯ button.');
  menuItem(id, 'menu-customize');
  const page: HTMLElement = document.getElementById('sprites-customize')!;
  check(!page.hidden && document.getElementById('sprites-main')!.hidden && document.getElementById('customize-title')!.textContent === 'Customize PMD sprite', 'The Customize page must replace the sprite list and be named after the sprite.');
  check(popup().getAttribute('aria-labelledby') === 'customize-title' && document.activeElement === field('customize-speed'), 'The Customize page must name the dialog and focus the first control.');
  const all: string = 'hop,idle,shock,sleep,tumbleback,walk';
  check(options('customize-speed') === '0.5,0.75,1,1.5,2' && ['work', 'blocked', 'waiting', 'done'].every((state: string): boolean => options(`customize-${state}`) === all), 'Speed and every animation must be listed for every state.');
  check(field('customize-speed').value === '1' && field('customize-work').value === 'shock' && field('customize-blocked').value === 'idle' && field('customize-waiting').value === 'idle' && field('customize-done').value === 'sleep', 'The defaults must be Speed 1×, Shock, Idle, Idle and Sleep.');
  const panelBox: DOMRect = popup().getBoundingClientRect();
  check(Array.from(document.querySelectorAll<HTMLElement>('#sprites-customize select, #sprites-customize button')).every((control: HTMLElement): boolean => control.getBoundingClientRect().right <= panelBox.right && control.getBoundingClientRect().left >= panelBox.left), 'The Customize controls must fit inside the popup.');
  check(Array.from(document.querySelectorAll<HTMLElement>('#customize-fields select')).every((select: HTMLElement): boolean => near(select.getBoundingClientRect().width, select.parentElement!.getBoundingClientRect().width)), 'Each Customize select must fill its column.');
  choose('customize-done', 'hop');
  await until((): boolean => doneImage() !== resting && !(document.getElementById('customize-fields') as HTMLFieldSetElement).disabled);
  check(JSON.stringify(savedSettings()) === JSON.stringify({ [id]: { done: 'hop' } }), `Only the changed setting must be saved, got ${JSON.stringify(savedSettings())}.`);
  check(document.activeElement === field('customize-done') && field('customize-done').value === 'hop', 'The changed control must keep focus and show the saved value.');
  const normal: number = doneDuration();
  choose('customize-speed', '2');
  await until((): boolean => Math.abs(doneDuration() - normal / 2) < 0.001 && !(document.getElementById('customize-fields') as HTMLFieldSetElement).disabled);
  check(JSON.stringify(savedSettings()) === JSON.stringify({ [id]: { speed: 2, done: 'hop' } }), `Speed must be saved with the animation, got ${JSON.stringify(savedSettings())}.`);
  sessionStorage.setItem('customize-duration', String(doneDuration()));
  button('customize-back').click();
  check(document.getElementById('sprites-customize')!.hidden && !document.getElementById('sprites-main')!.hidden && popup().getAttribute('aria-labelledby') === 'sprites-title', 'Back must show the sprite list again.');
  check(document.activeElement === more(id), 'Back must return focus to the ⋯ button.');
}

export async function verifyCustomizeReload(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await until((): boolean => doneImage().includes('blob:'));
  check(Math.abs(doneDuration() - Number(sessionStorage.getItem('customize-duration'))) < 0.001, 'The saved speed and done animation must survive a reload.');
  const hop: string = doneImage();
  // The sprite's default shows in the Poké Ball menu, an agent's own choice wins, and choosing the default again clears it.
  (doneCard().querySelector('.species-picker') as HTMLButtonElement).click();
  workOptions();
  const listed = (): HTMLElement => document.querySelector<HTMLElement>('#anim-list [aria-selected="true"]')!;
  const doneSaves = (): number => fixture.calls.filter((call): boolean => call.method === 'storage.set' && call.params!.key.endsWith('.done')).length;
  check(document.querySelector('#anim-states [aria-pressed="true"]')!.getAttribute('data-state') === 'done' && listed().dataset.value === 'hop' && listed().querySelector('.tag')!.textContent === 'default', 'The sprite default must be selected and tagged in the Poké Ball menu.');
  const saved: number = doneSaves();
  chooseWork('idle');
  await until((): boolean => doneSaves() > saved && doneImage() !== hop);
  check(!listed().querySelector('.tag') && listed().dataset.value === 'idle', 'An agent choice must win over the sprite default.');
  chooseWork('hop');
  await until((): boolean => doneImage() === hop && listed().querySelector('.tag') !== null);
  check(fixture.calls.filter((call): boolean => call.method === 'storage.set' && call.params!.key.endsWith('.done')).pop()!.params!.value === '', 'Choosing the default must clear the agent choice.');
  (document.getElementById('species-panel') as HTMLElement).hidePopover();
  await openSprites();
  const id: string = rowId()[0];
  menuItem(id, 'menu-customize');
  check(field('customize-speed').value === '2' && field('customize-done').value === 'hop' && field('customize-blocked').value === 'idle', 'The Customize page must show the saved settings after a reload.');
  button('customize-reset').click();
  await until((): boolean => doneImage() !== hop && !(document.getElementById('customize-fields') as HTMLFieldSetElement).disabled);
  check(JSON.stringify(savedSettings()) === '{}' && field('customize-speed').value === '1' && field('customize-done').value === 'sleep', 'Reset must clear the saved settings and show the defaults.');
  await closeSprites();
  await openSprites();
  check(!document.getElementById('sprites-main')!.hidden, 'Reopening the menu must start on the sprite list.');
  await deleteDatabase();
  return 'speed, idle and done animation are saved per sprite, used by the cards and survive a reload';
}

async function sendFiles(files: File[]): Promise<void> {
  const transfer: DataTransfer = new DataTransfer();
  transfer.items.add(await asZip(files));
  const input: HTMLInputElement = document.getElementById('sprites-import-input') as HTMLInputElement;
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
}

function pageShown(id: string): boolean { return !document.getElementById(id)!.hidden; }
function chooseRows(): HTMLLIElement[] { return Array.from(document.querySelectorAll<HTMLLIElement>('#choose-list li')); }
function chooseBox(label: string): HTMLInputElement { return chooseRows().find((item: HTMLLIElement): boolean => item.dataset.label === label)!.querySelector('input')!; }
function chooseText(id: string): string { return document.getElementById(id)!.textContent!; }
function visibleLabels(): string { return chooseRows().filter((item: HTMLLIElement): boolean => !item.hidden).map((item: HTMLLIElement): string => item.dataset.label!).join(); }

// Choosing which animations to keep: the list opens at once with everything ticked, then Clear, Select all, the filter, and only the chosen sheets are kept.
export async function verifyChoose(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  check(document.getElementById('sprites-prompt') === null && document.getElementById('import-everything') === null, 'There must be no step before the animation list.');
  check(popup().getAttribute('aria-labelledby') === 'choose-title' && document.activeElement === button('choose-import'), 'The list must open at once, named Choose animations, with focus on Import.');
  check(chooseText('choose-sub') === 'PMD sprite · 5 extra animations', `The list must name the sprite and count the extras, got "${chooseText('choose-sub')}".`);
  check(rowId().length === 0, 'Nothing may be stored before Import is pressed.');
  check(visibleLabels() === 'walk,idle,sleep,broken,hop,huge,shock,tumble', `Required rows come first, then the extras by name, got ${visibleLabels()}.`);
  check(['walk', 'idle', 'sleep'].every((label: string): boolean => chooseBox(label).checked && chooseBox(label).disabled), 'Walk, Idle and Sleep must be ticked and locked.');
  check(chooseBox('broken').disabled && !chooseBox('broken').checked && chooseBox('huge').disabled && !chooseBox('huge').checked, 'Unusable animations must be locked and unticked.');
  check(['hop', 'shock', 'tumble'].every((label: string): boolean => chooseBox(label).checked && !chooseBox(label).disabled), 'Every usable animation must start ticked.');
  const detail = (label: string): string => chooseRows().find((item: HTMLLIElement): boolean => item.dataset.label === label)!.querySelector('.detail')!.textContent!;
  check(detail('huge').includes('300 KB') && detail('broken').length > 0 && detail('hop').includes('frames'), 'Each row must say why it cannot be used, or its frame count.');
  check(chooseRows().filter((item: HTMLLIElement): boolean => item.querySelector('.sprite-thumb') !== null).length === 6, 'Every usable row must have a thumbnail.');
  const idleEntry = resolveAnimation(parseAnimData(await (await fetch('/assets/0025/AnimData.xml')).text()), 'Idle')!;
  const idleImage = await decodeSheet(await (await fetch('/assets/0025/Idle-Anim.png')).blob());
  const idleBounds = opaqueBounds(idleImage.data, idleImage.width, { width: idleEntry.width, height: idleEntry.height, row: 0 }, 'Idle');
  const fit: number = Math.min(32 / (idleBounds.right - idleBounds.left), 32 / (idleBounds.bottom - idleBounds.top));
  const zoom: number = fit >= 1 ? Math.floor(fit) : fit;
  const idleThumb: HTMLElement = chooseRows().find((item: HTMLLIElement): boolean => item.dataset.label === 'idle')!.querySelector('.sprite-thumb')!;
  check(idleThumb.style.width === `${(idleBounds.right - idleBounds.left) * zoom}px` && idleThumb.style.height === `${(idleBounds.bottom - idleBounds.top) * zoom}px`, 'A thumbnail must show only the opaque part of the sprite, so it sits in the middle of its box.');
  // Every thumbnail with more than one frame loops it, frame by frame at the frame's own time.
  const frameCount = (row: HTMLLIElement): number => Number(/(\d+) frame/.exec(row.querySelector('.detail')!.textContent!)![1]);
  const thumbOf = (row: HTMLLIElement): HTMLElement => row.querySelector('.sprite-thumb')!;
  check(chooseRows().filter((row: HTMLLIElement): boolean => thumbOf(row) !== null && frameCount(row) > 1).every((row: HTMLLIElement): boolean => thumbOf(row).getAnimations().length === 1), 'Each thumbnail with several frames must play its animation.');
  const played: Animation = thumbOf(chooseRows().find((item: HTMLLIElement): boolean => item.dataset.label === 'idle')!).getAnimations()[0];
  const times: number[] = idleEntry.ticks.map((tick: number): number => tick * 1000 / 60);
  const keyframes: ComputedKeyframe[] = (played.effect as KeyframeEffect).getKeyframes();
  let at: number = 0;
  check(keyframes.length === times.length + 1 && played.effect!.getTiming().duration === times.reduce((sum: number, time: number): number => sum + time, 0) && played.effect!.getTiming().iterations === Infinity
    && times.every((time: number, index: number): boolean => {
      const frame: ComputedKeyframe = keyframes[index];
      const ok: boolean = near(Number(frame.offset) * Number(played.effect!.getTiming().duration), at) && frame.backgroundPosition === `${-(index * idleEntry.width + idleBounds.left) * zoom}px ${-idleBounds.top * zoom}px`;
      at += time;
      return ok;
    }), 'The idle thumbnail must step through its frames with the frame times, in the same box as the first frame.');
  check(chooseText('choose-total').startsWith('6 selected · ') && chooseText('choose-import') === 'Import 6' && chooseText('choose-all') === 'Clear', 'Everything usable starts selected.');
  button('choose-all').click();
  check(!chooseBox('hop').checked && chooseText('choose-import') === 'Import 3' && chooseText('choose-all') === 'Select all', 'Clear must untick every extra animation.');
  button('choose-all').click();
  check(chooseBox('hop').checked && chooseBox('shock').checked && chooseBox('tumble').checked && chooseText('choose-import') === 'Import 6' && chooseText('choose-all') === 'Clear', 'Select all must tick every usable animation again.');
  button('choose-all').click();
  const filter: HTMLInputElement = document.getElementById('choose-filter') as HTMLInputElement;
  filter.value = 'hop';
  filter.dispatchEvent(new Event('input', { bubbles: true }));
  check(visibleLabels() === 'hop' && document.getElementById('choose-empty')!.hidden, `The filter must hide other rows, got ${visibleLabels()}.`);
  filter.value = 'zzz';
  filter.dispatchEvent(new Event('input', { bubbles: true }));
  check(visibleLabels() === '' && !document.getElementById('choose-empty')!.hidden, 'The filter must say when nothing matches.');
  filter.value = '';
  filter.dispatchEvent(new Event('input', { bubbles: true }));
  chooseBox('hop').click();
  check(chooseText('choose-import') === 'Import 4', 'Ticking Hop must raise the count.');
  button('choose-import').click();
  await until((): boolean => status() === 'Imported PMD sprite. Rename it in the ⋯ menu.');
  check(pageShown('sprites-main') && rowId().length === 1 && document.activeElement === button('sprites-import'), 'After importing, the sprite list must show again with focus on Import.');
  await closeSprites();
  await pickInPicker('PMD sprite');
  await until((): boolean => cardTitle() === 'Change Pokémon: PMD sprite');
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(workOptions() === 'hop,idle,sleep,walk', `Only the chosen animation must be kept, got ${workOptions()}.`);
  (document.getElementById('species-panel') as HTMLElement).hidePopover();
  await openSprites();
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  button('choose-import').click();
  await until((): boolean => status() === 'Imported PMD sprite. Rename it in the ⋯ menu. 2 extra animations skipped.');
  check(rowId().length === 2, 'Pressing Import on the untouched list must import every usable animation as a separate sprite.');
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  check(chooseBox('hop').checked && chooseText('choose-import') === 'Import 6', 'The list must start with everything ticked again.');
  button('choose-all').click();
  chooseBox('hop').click();
  check(chooseText('choose-import') === 'Import 4', 'Clear then Hop must select Hop alone.');
  button('choose-import').click();
  await until((): boolean => status() === 'PMD sprite is already imported.');
  document.body.classList.add('paused');
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  check(chooseRows().every((row: HTMLLIElement): boolean => row.querySelector('.sprite-thumb') === null || row.querySelector('.sprite-thumb')!.getAnimations().length === 0), 'Thumbnails must stay still while motion is paused.');
  document.body.classList.remove('paused');
  check(document.getElementById('choose-cancel') === null && button('choose-back').getAttribute('aria-label') === 'Cancel import', 'The list must have the back arrow as its only way to cancel.');
  button('choose-back').click();
  check(pageShown('sprites-main') && rowId().length === 2 && document.activeElement === button('sprites-import'), 'The back arrow must store nothing and return to the list.');
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  await closeSprites();
  await openSprites();
  check(pageShown('sprites-main') && rowId().length === 2, 'Closing the menu must drop the pending import.');
  await deleteDatabase();
  return 'animations can be chosen on import and only the chosen ones are kept';
}

// A noise PNG is incompressible, so a few of them pass the 1 MB pack limit.
async function noiseSheet(name: string, side: number): Promise<File> {
  const canvas: HTMLCanvasElement = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const context: CanvasRenderingContext2D = canvas.getContext('2d')!;
  const image: ImageData = context.createImageData(side, side);
  for (let offset: number = 0; offset < image.data.length; offset += 65536) crypto.getRandomValues(image.data.subarray(offset, offset + 65536));
  for (let alpha: number = 3; alpha < image.data.length; alpha += 4) image.data[alpha] = 255;
  context.putImageData(image, 0, 0);
  return new File([await new Promise<Blob>((resolve: (blob: Blob) => void): void => canvas.toBlob((blob: Blob | null): void => resolve(blob!), 'image/png'))], name, { type: 'image/png' });
}

export async function verifyChooseLimit(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  const frame = (file: string, row: number): Record<string, unknown> => ({ file, width: 16, height: 16, columns: 4, row, durations: [100, 100, 100, 100] });
  const side: number = 256;
  const big = (file: string): Record<string, unknown> => ({ file, width: side, height: side, columns: 1, row: 0, durations: [100] });
  const names: string[] = ['n0', 'n1', 'n2', 'n3', 'n4'];
  const sheets: File[] = await Promise.all(names.map((name: string): Promise<File> => noiseSheet(`${name}.png`, side)));
  check(sheets.every((sheet: File): boolean => sheet.size < 256 * 1024 && sheet.size * 5 > 1024 * 1024), `The noise sheets must be under 256 KB each and over 1 MB together, got ${sheets.map((sheet: File): number => sheet.size).join()}.`);
  const [, walk, idle]: File[] = await fixtureFiles();
  const pack: File = manifest({ animations: { walk: frame('walk.png', 1), idle: frame('idle.png', 0), sleep: frame('idle.png', 0), ...Object.fromEntries(names.map((name: string): [string, unknown] => [name, big(`${name}.png`)])) } });
  const files: File[] = [pack, walk, idle, ...sheets];
  await openSprites();
  await sendFiles(files);
  await until((): boolean => pageShown('sprites-choose') || status() !== '');
  check(pageShown('sprites-choose'), `The zip must reach the animation list, but the menu said "${status()}".`);
  check(chooseText('choose-sub') === 'Test Mon · 5 extra animations', `Five usable extras must be counted, got "${chooseText('choose-sub')}".`);
  const ticked: string[] = names.filter((name: string): boolean => chooseBox(name).checked);
  check(ticked.length === 4 && chooseText('choose-import') === 'Import 7', `The first ticks must stop when the limit is reached, got ${ticked.join()}.`);
  button('choose-all').click();
  button('choose-all').click();
  check(names.filter((name: string): boolean => chooseBox(name).checked).join() === ticked.join(), 'Select all must tick the same animations that fit.');
  const left: string = names.find((name: string): boolean => !chooseBox(name).checked)!;
  check(chooseBox(left).disabled && chooseBox(left).title === 'Over the 1 MB limit' && Number(/· (\d+) KB of 1024 KB/.exec(chooseText('choose-total'))![1]) <= 1024, 'The animation that does not fit must be locked and say why.');
  chooseBox(ticked[0]).click();
  check(!chooseBox(left).disabled, 'Unticking one animation must make room again.');
  chooseBox(ticked[0]).click();
  check(chooseText('choose-import') === 'Import 7', 'Ticking it again must give the same count.');
  button('choose-import').click();
  await until((): boolean => status() === 'Imported Test Mon. 1 extra animation skipped.');
  await deleteDatabase();
  return 'the chosen animations stay inside the 1 MB limit';
}

// pack.json extras are plain loops; one of them shares walk.png, one names a PNG the zip does not have.
export async function verifyPackExtras(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  const frame = (file: string, row: number): Record<string, unknown> => ({ file, width: 16, height: 16, columns: 4, row, durations: [100, 100, 100, 100] });
  const [, walk, idle]: File[] = await fixtureFiles();
  const pack: File = manifest({ animations: {
    walk: frame('walk.png', 1), idle: frame('idle.png', 0), sleep: frame('idle.png', 0),
    Hop: frame('idle.png', 0), 'Big jump': frame('walk.png', 1), Ghost: frame('ghost.png', 0)
  } });
  await openSprites();
  await importFiles([pack, walk, idle], /^Imported Test Mon\. 1 extra animation skipped\.$/);
  await closeSprites();
  await pickInPicker('Test Mon');
  await until((): boolean => cardTitle() === 'Change Pokémon: Test Mon');
  (document.querySelector('.species-picker') as HTMLButtonElement).click();
  check(workOptions() === 'big jump,hop,idle,sleep,walk', `pack.json extras must be listed by name, got ${workOptions()}.`);
  chooseWork('big jump');
  await until((): boolean => fixture.calls.some((call): boolean => call.method === 'storage.set' && call.params!.key.endsWith('.work') && call.params!.value === 'big jump'));
  check(perch().querySelector<HTMLElement>('.sprite')!.dataset.turning === 'false', 'A pack.json extra must be a plain loop.');
  await deleteDatabase();
  return 'pack.json extra animations import as plain Work choices';
}

// The first roster refresh runs before the slow sprite load ends; the saved choice must still show the imported sprite.
export async function prepareSlowLoad(): Promise<void> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 800); });
  await importFiles(await fixtureFiles(), /^Imported Test Mon\./);
  await pickInPicker('Test Mon');
  await until((): boolean => cardTitle() === 'Change Pokémon: Test Mon');
}

export async function verifySlowLoad(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await until((): boolean => cardTitle() === 'Change Pokémon: Test Mon' && spriteImage().includes('blob:'));
  await deleteDatabase();
  return 'a saved imported sprite shows after a slow sprite load';
}

async function deleteDatabase(): Promise<void> {
  await new Promise<void>((resolve: () => void, reject: (reason: Error) => void): void => {
    const request: IDBOpenDBRequest = indexedDB.deleteDatabase('pokemon-agents.sprites');
    request.onsuccess = (): void => resolve();
    request.onerror = (): void => reject(request.error ?? new Error('Could not delete the test database.'));
  });
}

// Real mouse clicks are done by the test runner between prepare* and verify*; a script click would not trigger light dismiss.
export async function prepareToastClose(): Promise<void> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  await importFiles([new File(['{'], 'pack.json')], /pack\.json: not valid JSON/);
  check(toast().matches(':popover-open') && popup().contains(toast()), 'The toast must be open inside the menu.');
}

export async function verifyMenuStaysOpen(): Promise<string> {
  await until((): boolean => !toast().matches(':popover-open'));
  check(popup().matches(':popover-open'), 'Dismissing the message must not close the Sprites menu.');
  return 'the toast close button leaves the menu open';
}

export async function prepareToastClosedMenu(): Promise<void> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await importFiles([new File(['{'], 'pack.json')], /pack\.json: not valid JSON/);
  check(toast().matches(':popover-open') && !popup().contains(toast()) && !popup().matches(':popover-open'), 'With the menu closed the toast must be open outside it.');
}

export async function verifyToastGone(): Promise<string> {
  await until((): boolean => !toast().matches(':popover-open'));
  return 'the toast close button works with the menu closed';
}

function near(actual: number, expected: number): boolean { return Math.abs(actual - expected) <= 1; }
function columns(selector: string): number { return getComputedStyle(document.querySelector(selector)!).gridTemplateColumns.split(' ').length; }

function insidePopup(): boolean {
  const box: DOMRect = popup().getBoundingClientRect();
  return Array.from(popup().querySelectorAll<HTMLElement>('button, input, select')).every((control: HTMLElement): boolean => {
    const rect: DOMRect = control.getBoundingClientRect();
    return rect.width === 0 || control.closest('#sprites-toast') !== null || (rect.left >= box.left - 1 && rect.right <= box.right + 1);
  });
}

// Popups follow the panel width: about 90 % of it, never below the old fixed width, and wide popups use more columns.
export async function verifyPopupWidth(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  await importFiles([new File(['{'], 'pack.json')], /pack\.json: not valid JSON/);
  // The popups fill the panel with the same 12 px on both sides, at any panel width.
  const expected: number = innerWidth - 24;
  const box: DOMRect = popup().getBoundingClientRect();
  check(near(box.width, expected) && near(box.left, 12) && near(innerWidth - box.right, 12), `The Sprites menu must be ${expected} px wide with 12 px on both sides at a ${innerWidth} px panel, got ${box.width} px between ${box.left} and ${innerWidth - box.right}.`);
  const toastBox: DOMRect = toast().getBoundingClientRect();
  check(near(toastBox.width, expected) && near(toastBox.left, box.left) && near(toastBox.right, box.right), 'The toast must have the width and edges of the Sprites menu.');
  await sendFiles(await extraFiles());
  await until((): boolean => pageShown('sprites-choose'));
  const wide: boolean = popup().clientWidth - 24 >= 480;
  check(columns('#choose-list') === (wide ? 2 : 1), `The choose list must use ${wide ? 2 : 1} column(s).`);
  check(popup().scrollWidth <= popup().clientWidth && insidePopup(), 'The Sprites menu must not overflow sideways.');
  await closeSprites();
  const credits: HTMLElement = document.getElementById('credits-popup')!;
  credits.showPopover();
  check(near(credits.getBoundingClientRect().width, expected) && near(credits.getBoundingClientRect().left, 12), 'The credits popup must have the same width and edges as the Sprites menu.');
  credits.hidePopover();
  openPicker();
  button('battle-fight').click();
  const panel: HTMLElement = document.getElementById('species-panel')!;
  const list: DOMRect = document.querySelector('main')!.getBoundingClientRect();
  const ball: number = list.width - 16;
  const ballBox: DOMRect = panel.getBoundingClientRect();
  check(near(ballBox.width, ball), `The Poké Ball menu must be ${ball} px wide, got ${ballBox.width}.`);
  check(near(ballBox.left - list.left, 8) && near(list.right - ballBox.right, 8), `The Poké Ball menu must keep 8 px on both sides at a ${innerWidth} px panel, got ${ballBox.left - list.left} and ${list.right - ballBox.right}.`);
  const ballStyle: CSSStyleDeclaration = getComputedStyle(panel);
  const narrowBall: boolean = panel.clientWidth - parseFloat(ballStyle.paddingLeft) - parseFloat(ballStyle.paddingRight) <= 17 * parseFloat(ballStyle.fontSize);
  check(columns('#anim-states') === (narrowBall ? 2 : 4), `The state buttons must use ${narrowBall ? 2 : 4} column(s).`);
  return `popups are ${Math.round(box.width)} px and ${Math.round(ball)} px wide at a ${innerWidth} px panel`;
}

function claudeCards(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.agent-card')).filter((card: HTMLElement): boolean =>
    card.querySelector('.agent-icon')!.getAttribute('aria-label')!.trim().toLowerCase().startsWith('claude'));
}
function pickerTitle(card: HTMLElement): string { return card.querySelector<HTMLElement>('.species-picker')!.title; }
function openPickerOf(card: HTMLElement): void {
  card.querySelector<HTMLButtonElement>('.species-picker')!.click();
  if (!document.getElementById('battle-menu')!.hidden) button('battle-pokemon').click();
}
function pickerRows(): HTMLElement[] { return Array.from(document.querySelectorAll<HTMLElement>('#species-results .species-row')); }
function rowName(pickerRow: HTMLElement): string { return pickerRow.querySelector('[role="option"]')!.textContent!.replace(' ✓', ''); }
function rowPin(name: string): HTMLButtonElement { return pickerRows().find((pickerRow: HTMLElement): boolean => rowName(pickerRow) === name)!.querySelector<HTMLButtonElement>('.species-pin')!; }
async function untilDefaults(condition: (defaults: Record<string, unknown>) => boolean): Promise<void> {
  for (let frame: number = 0; frame < 120; frame++) {
    if (condition(await storedDefaults())) return;
    await new Promise<number>(requestAnimationFrame);
  }
  throw new Error('The stored agent defaults did not reach the expected value.');
}

// How far the opaque pixels of a thumbnail are from the middle of its box, in px. Paints the thumbnail by its own CSS onto a canvas.
async function artOffset(box: HTMLElement): Promise<number> {
  const thumb: HTMLElement = box.querySelector<HTMLElement>('.sprite-thumb')!;
  const image: HTMLImageElement = new Image();
  image.src = thumb.style.backgroundImage.slice(5, -2);
  await image.decode();
  const size: number = box.offsetWidth;
  const [width, height]: number[] = [thumb.offsetWidth, thumb.offsetHeight];
  const [left, top]: number[] = [(size - width) / 2, (size - height) / 2];
  const [shiftX, shiftY]: number[] = thumb.style.backgroundPosition.split(' ').map(parseFloat);
  const zoom: number = parseFloat(thumb.style.backgroundSize) / image.naturalWidth;
  const canvas: HTMLCanvasElement = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context: CanvasRenderingContext2D = canvas.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  context.beginPath();
  context.rect(left, top, width, height);
  context.clip();
  context.drawImage(image, left + shiftX, top + shiftY, image.naturalWidth * zoom, image.naturalHeight * zoom);
  const { data }: ImageData = context.getImageData(0, 0, size, size);
  const bounds = { left: size, top: size, right: 0, bottom: 0 };
  for (let index: number = 0; index < size * size; index++) {
    if (data[index * 4 + 3] === 0) continue;
    const [x, y]: number[] = [index % size, Math.floor(index / size)];
    bounds.left = Math.min(bounds.left, x); bounds.right = Math.max(bounds.right, x + 1);
    bounds.top = Math.min(bounds.top, y); bounds.bottom = Math.max(bounds.bottom, y + 1);
  }
  return Math.max(Math.abs(bounds.left + bounds.right - size), Math.abs(bounds.top + bounds.bottom - size)) / 2;
}

// Thumbnails are cropped once the sheet is measured, so give them a moment.
async function untilCentred(boxes: HTMLElement[]): Promise<void> {
  check(boxes.length > 0, 'There must be thumbnails to check.');
  let worst: number = 0;
  for (let frame: number = 0; frame < 120; frame++) {
    worst = Math.max(...await Promise.all(boxes.map(artOffset)));
    if (worst <= 1) return;
    await new Promise<number>(requestAnimationFrame);
  }
  throw new Error(`A sprite thumbnail is ${worst}px off the middle of its box.`);
}

async function storedDefaults(): Promise<Record<string, unknown>> {
  return ((await orca.host.call('storage.get', { key: 'sprites.agent-defaults' })) as { value: Record<string, unknown> | null }).value ?? {};
}

// A pin in the picker makes a sprite the default for agents of that kind that start later.
export async function verifyAgentDefault(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  fixture.agents[1].agent = ' CLAUDE ';
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => claudeCards().length === 2);
  const [first, second]: HTMLElement[] = claudeCards();
  const [firstBefore, secondBefore]: string[] = [pickerTitle(first), pickerTitle(second)];
  openPickerOf(first);
  const pins: HTMLButtonElement[] = Array.from(document.querySelectorAll<HTMLButtonElement>('#species-results .species-pin'));
  check(pins.length === pickerRows().length && pins.every((pin: HTMLButtonElement): boolean => pin.getAttribute('aria-pressed') === 'false' && pin.title.endsWith('agents') && pin.title.startsWith('Use ')), 'Every picker row must have an unpressed pin that names the agent kind.');
  const target: string = rowName(pickerRows().find((pickerRow: HTMLElement): boolean => `Change Pokémon: ${rowName(pickerRow)}` !== firstBefore && `Change Pokémon: ${rowName(pickerRow)}` !== secondBefore)!);
  rowPin(target).click();
  await untilDefaults((defaults: Record<string, unknown>): boolean => Object.keys(defaults).length === 1);
  check(Object.keys(await storedDefaults()).join() === 'claude', 'The default must be stored under the cleaned agent name, so " CLAUDE " and "Claude" share it.');
  await until((): boolean => rowPin(target).getAttribute('aria-pressed') === 'true');
  check(document.getElementById('species-panel')!.matches(':popover-open'), 'Pinning must keep the picker open.');
  check(Array.from(document.querySelectorAll<HTMLElement>('#species-results [aria-pressed="true"]')).length === 1, 'Only the pinned row may look pressed.');
  check(pickerTitle(first) === firstBefore && pickerTitle(second) === secondBefore, 'Pinning must not change a sprite already on screen.');

  fixture.agents.push({ ...fixture.agents[0], id: 'later-claude', paneKey: 'tab:later-claude' });
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => claudeCards().length === 3);
  const later: HTMLElement = claudeCards().find((card: HTMLElement): boolean => card !== first && card !== second)!;
  await until((): boolean => pickerTitle(later) === `Change Pokémon: ${target}`);

  openPickerOf(second);
  const own: string = rowName(pickerRows().find((pickerRow: HTMLElement): boolean => rowName(pickerRow) !== target)!);
  (pickerRows().find((pickerRow: HTMLElement): boolean => rowName(pickerRow) === own)!.querySelector('[role="option"]') as HTMLButtonElement).click();
  await until((): boolean => pickerTitle(second) === `Change Pokémon: ${own}`);

  openPickerOf(first);
  rowPin(target).click();
  await untilDefaults((defaults: Record<string, unknown>): boolean => Object.keys(defaults).length === 0);
  await until((): boolean => rowPin(target).getAttribute('aria-pressed') === 'false');
  check(pickerTitle(second) === `Change Pokémon: ${own}`, 'An agent with a saved choice must keep it.');
  check(pickerTitle(first) === firstBefore && pickerTitle(later) === `Change Pokémon: ${target}`, 'Removing the default must not change a sprite already on screen.');
  fixture.agents.pop();
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => claudeCards().length === 2);

  const search: HTMLInputElement = document.getElementById('species-search') as HTMLInputElement;
  search.value = target;
  search.dispatchEvent(new Event('input'));
  const shiftEnter = (): void => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })); };
  shiftEnter();
  await untilDefaults((defaults: Record<string, unknown>): boolean => Object.keys(defaults).length === 1);
  shiftEnter();
  await untilDefaults((defaults: Record<string, unknown>): boolean => Object.keys(defaults).length === 0);
  check(pickerTitle(first) === firstBefore, 'Shift+Enter must not change a sprite already on screen.');

  fixture.agents[2].agent = '';
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => document.querySelector('.agent-icon[aria-label=" agent details"]') !== null);
  openPickerOf(document.querySelector('.agent-icon[aria-label=" agent details"]')!.closest('.agent-card') as HTMLElement);
  check(pickerRows().length > 0 && document.querySelectorAll('#species-results .species-pin').length === 0, 'An agent without a name must get no pins.');
  return `${target} pinned for Claude agents, saved choice kept, unpinned`;
}

function bytesOf(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return file.arrayBuffer().then((buffer: ArrayBuffer): Uint8Array<ArrayBuffer> => new Uint8Array(buffer));
}

async function zipFile(name: string, entries: FixtureEntry[]): Promise<File> {
  return new File([await makeZip(entries)], name, { type: 'application/zip' });
}

export async function verifyZip(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  await openSprites();
  const [packFile, walk, idle]: File[] = await fixtureFiles();
  const mint: FixtureEntry[] = [
    { name: 'Test Mon/pack.json', data: await bytesOf(packFile), method: 8 },
    { name: 'Test Mon/walk.png', data: await bytesOf(walk) }, { name: 'Test Mon/idle.png', data: await bytesOf(idle), method: 8 }
  ];
  await importFiles([await zipFile('test.zip', mint)], /^Imported Test Mon\.$/);
  check(rows().length === 1, 'A pack.json zip must import.');
  await importFiles([await zipFile('again.zip', mint)], /^Test Mon is already imported\.$/);
  const real: File = new File([realZip()], 'mint.zip', { type: 'application/zip' });
  await importFiles([real], /^Imported Mint Blob\.$/);
  check(rows().length === 2, 'A zip made by the zip tool must import.');

  const pikachu = await folderFiles(25, ['Walk', 'Idle', 'Sleep', 'Shock', 'Tumble', 'TumbleBack']);
  const pmd: FixtureEntry[] = [
    { name: '0025/AnimData.xml', data: new TextEncoder().encode(pikachu.xml), method: 8 },
    ...(await Promise.all(pikachu.files.slice(1).map(async (file: File): Promise<FixtureEntry> => ({ name: `0025/${file.name}`, data: await bytesOf(file) })))),
    { name: '0025/0000/0001/AnimData.xml', data: new TextEncoder().encode('<not-used/>') }, { name: '__MACOSX/0025/._AnimData.xml', data: new Uint8Array(4) }
  ];
  await importFiles([await zipFile('0025.zip', pmd)], /^Imported PMD sprite\. Rename it in the ⋯ menu\.$/);
  check(rows().length === 3, 'A PMD folder zip must import.');

  await importFiles([await zipFile('a.zip', mint), packFile], /Loose files are not accepted/, false);
  await importFiles([await zipFile('x.zip', mint), await zipFile('y.zip', mint)], /Loose files are not accepted/, false);
  const later: (name: string, bytes: number[]) => File = (name: string, bytes: number[]): File => new File([Uint8Array.from([...bytes, 0, 0, 0, 0])], name);
  await importFiles([later('x.rar', [0x52, 0x61, 0x72, 0x21, 0x1a, 7, 1, 0])], /^RAR archives are not supported\. Re-save it as a \.zip\.$/, false);
  await importFiles([later('x.7z', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])], /^7z archives are not supported\. Re-save it as a \.zip\.$/, false);
  await importFiles([later('x.tar.gz', [0x1f, 0x8b, 8, 0])], /^gzip archives are not supported\. Re-save it as a \.zip\.$/, false);
  await importFiles([later('picture.zip', [137, 80, 78, 71, 13, 10, 26, 10])], /Loose files are not accepted/);
  const renamed: File = await zipFile('mint.rar', mint);
  await importFiles([renamed], /^Test Mon is already imported\.$/, false);
  await importFiles([await zipFile('none.zip', [{ name: 'readme.txt', data: new Uint8Array(3) }])], /The zip has no pack\.json or AnimData\.xml/);
  await importFiles([await zipFile('two.zip', [{ name: 'a/pack.json', data: new Uint8Array(2) }, { name: 'b/pack.json', data: new Uint8Array(2) }])], /more than one sprite folder/);
  await importFiles([await zipFile('crc.zip', [{ name: 'pack.json', data: await bytesOf(packFile), crc: 5 }, { name: 'walk.png', data: await bytesOf(walk) }, { name: 'idle.png', data: await bytesOf(idle) }])], /pack\.json: the zip entry is damaged/);
  await importFiles([await zipFile('big.zip', [{ name: 'pack.json', data: await bytesOf(packFile) }, { name: 'walk.png', data: await bytesOf(walk), declaredSize: 300 * 1024 }, { name: 'idle.png', data: await bytesOf(idle) }])], /walk\.png is 300 KB; each sheet may be at most 256 KB/);
  await importFiles([new File([Uint8Array.from([0x50, 0x4b, 3, 4, ...new Array(200).fill(0)])], 'broken.zip')], /This is not a zip file/);
  await deleteDatabase();
  return 'zip import works for pack.json and PMD folders and rejects bad zips';
}
