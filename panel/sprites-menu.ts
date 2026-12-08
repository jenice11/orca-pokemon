import { animationChoices, userCharacters, type AnimationChoice, type Character } from './characters.ts';
import { createThumb, element } from './dom.ts';
import { MAX_PACK_BYTES, PACK_ANIMATIONS, type PackAnimationName } from './pack.ts';
import { SPEEDS, STATES, compactSettings, defaultAnimation, resolveSpeed, type SpriteSettings, type State } from './sprite-settings.ts';
import { deletePack, inspectSprites, renamePack, type Candidate, type ImportResult, type Inspection } from './user-sprites.ts';

// What the menu needs from the panel: the companions and the picker live in main.ts.
export interface SpritesMenuHost {
  // Companions read their saved sprite choice again (a deleted pack falls back, a returned pack is used again).
  reloadChoices(): void;
  // The name of a sprite changed: companions using it redraw.
  refreshCompanions(character: Character): void;
  // The sprite list changed: the picker redraws if it is open.
  refreshPicker(): void;
  // Saves the sprite's settings (an empty object resets them) and redraws the companions that use it.
  saveSettings(character: Character, settings: SpriteSettings): Promise<void>;
  // Removes the per-agent-kind defaults that name a deleted sprite.
  clearAgentDefaults(character: Character): Promise<void>;
}

const spritesPopup: HTMLElement = element('sprites-popup');
const spritesImport: HTMLButtonElement = element('sprites-import');
const spritesImportInput: HTMLInputElement = element('sprites-import-input');
const spritesToast: HTMLElement = element('sprites-toast');
const spritesToastText: HTMLElement = element('sprites-toast-text');
const spritesEmpty: HTMLElement = element('sprites-empty');
const spritesList: HTMLElement = element('sprites-list');
const spritesHelp: HTMLElement = element('sprites-help');
const spritesHelpToggle: HTMLElement = element('sprites-help-toggle');
const spritesToastHome: HTMLElement = spritesToast.parentElement!;
const spritesMain: HTMLElement = element('sprites-main');
const customizePage: HTMLElement = element('sprites-customize');
const customizeTitle: HTMLElement = element('customize-title');
const promptPage: HTMLElement = element('sprites-prompt');
const choosePage: HTMLElement = element('sprites-choose');
const chooseList: HTMLElement = element('choose-list');
const chooseTotal: HTMLElement = element('choose-total');
const chooseAll: HTMLButtonElement = element('choose-all');
const chooseImport: HTMLButtonElement = element('choose-import');
const chooseFilter: HTMLInputElement = element('choose-filter');
const importEverything: HTMLButtonElement = element('import-everything');
const importChoose: HTMLButtonElement = element('import-choose');
const customizeFields: HTMLFieldSetElement = element('customize-fields');
const customizeSpeed: HTMLSelectElement = element('customize-speed');
const customizeStates: Record<State, HTMLSelectElement> = {
  work: element('customize-work'),
  blocked: element('customize-blocked'),
  waiting: element('customize-waiting'),
  done: element('customize-done')
};

let host: SpritesMenuHost;

export function setupSpritesMenu(menuHost: SpritesMenuHost): void {
  host = menuHost;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

function hideToast(): void {
  clearTimeout(toastTimer);
  if (spritesToast.matches(':popover-open')) spritesToast.hidePopover();
}

// Sits just above the Sprites menu, or above the Sprites button while the menu is closed.
function placeToast(): void {
  const gap: number = 8;
  const anchor: HTMLElement = spritesPopup.matches(':popover-open') ? spritesPopup : element('sprites-button');
  const height: number = spritesToast.getBoundingClientRect().height;
  spritesToast.style.top = `${Math.max(16, anchor.getBoundingClientRect().top - gap - height)}px`;
}

// While the menu is open the toast lives inside it, so clicking the toast is not an outside click that closes the menu.
function hostToast(): void {
  const host: HTMLElement = spritesPopup.matches(':popover-open') ? spritesPopup : spritesToastHome;
  if (spritesToast.parentElement === host) return;
  hideToast();
  host.append(spritesToast);
}

// Messages about sprites appear as a short popup; errors stay longer.
export function notifySprites(message: string, isError: boolean = false): void {
  hostToast();
  spritesToastText.textContent = message;
  spritesToast.dataset.error = String(isError);
  spritesToast.setAttribute('role', isError ? 'alert' : 'status');
  if (!spritesToast.matches(':popover-open')) spritesToast.showPopover();
  placeToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, isError ? 8000 : 4000);
}

element('sprites-toast-close').addEventListener('click', hideToast);
spritesImport.addEventListener('click', (): void => spritesImportInput.click());
spritesImportInput.addEventListener('change', async (): Promise<void> => {
  const files: File[] = Array.from(spritesImportInput.files ?? []);
  spritesImportInput.value = '';
  if (files.length === 0) return;
  spritesImport.disabled = true;
  try {
    const next: Inspection = await inspectSprites(files);
    // Nothing to choose from: import at once, as before.
    if (next.candidates.length === 0) await complete(next, new Set<string>(), 0);
    else openPrompt(next);
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  } finally {
    spritesImport.disabled = false;
  }
});
spritesPopup.addEventListener('beforetoggle', (event: Event): void => {
  closeImport();
  closeCustomize();
  if ((event as ToggleEvent).newState === 'open') {
    hideToast();
    renderSprites();
    return;
  }
  if (spritesPopup.contains(spritesToast)) {
    hideToast();
    spritesToastHome.append(spritesToast);
  }
});
spritesHelpToggle.addEventListener('click', (): void => {
  const show: boolean = spritesHelp.hidden;
  spritesHelp.hidden = !show;
  spritesHelpToggle.setAttribute('aria-expanded', String(show));
});

const ICON_CHECK: string = 'M5 12l5 5L20 7';
const ICON_PENCIL: string = 'M17 3l4 4L7.5 20.5 2 22l1.5-5.5L17 3zM15 5l4 4';
const ICON_SLIDERS: string = 'M3 7h9M16 7h5M3 17h5M12 17h9M12 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0';
const ICON_TRASH: string = 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3';

function setIcon(button: HTMLButtonElement, label: string, path: string): void {
  button.setAttribute('aria-label', label);
  button.title = label;
  // Constant markup: path is one of the constants above, never user data.
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg>`;
}

function iconButton(label: string, path: string): HTMLButtonElement {
  const button: HTMLButtonElement = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  setIcon(button, label, path);
  return button;
}

function spriteRow(character: Character): HTMLLIElement {
  const row: HTMLLIElement = document.createElement('li');
  row.dataset.id = String(character.id);
  const box: HTMLSpanElement = createThumb(character.animations.idle, 48);
  const nameText: HTMLSpanElement = document.createElement('span');
  nameText.className = 'sprite-name';
  nameText.textContent = character.name;
  const nameInput: HTMLInputElement = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 40;
  nameInput.setAttribute('aria-label', `Name of ${character.name}`);
  const rename: HTMLButtonElement = iconButton(`Edit name of ${character.name}`, ICON_PENCIL);
  const customize: HTMLButtonElement = iconButton(`Customize ${character.name}`, ICON_SLIDERS);
  customize.dataset.action = 'customize';
  const remove: HTMLButtonElement = iconButton(`Delete ${character.name}`, ICON_TRASH);
  const nameRow: HTMLDivElement = document.createElement('div');
  nameRow.className = 'sprite-name-row';
  nameRow.append(nameText, rename, customize, remove);
  const counts: HTMLParagraphElement = document.createElement('p');
  counts.className = 'sprite-counts';
  counts.textContent = `Frames: ${PACK_ANIMATIONS.map((animation: PackAnimationName): string => `${animation} ${character.animations[animation].columns}`).join(' · ')}`;
  counts.title = 'Number of pictures (frames) in each animation';
  const fields: HTMLDivElement = document.createElement('div');
  fields.className = 'sprite-fields';
  fields.append(nameRow, counts);
  row.append(box, fields);
  let editing: boolean = false;
  const setEditing = (next: boolean): void => {
    editing = next;
    if (next) {
      nameInput.value = character.name;
      nameText.replaceWith(nameInput);
      setIcon(rename, `Save name for ${character.name}`, ICON_CHECK);
      nameInput.focus();
      nameInput.select();
      return;
    }
    nameInput.replaceWith(nameText);
    setIcon(rename, `Edit name of ${character.name}`, ICON_PENCIL);
  };
  rename.addEventListener('click', (): void => {
    if (editing) void renameSprite(character, nameInput.value);
    else setEditing(true);
  });
  customize.addEventListener('click', (): void => openCustomize(character));
  nameInput.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void renameSprite(character, nameInput.value);
    } else if (event.key === 'Escape') {
      // Cancel the edit without closing the whole popup.
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
      rename.focus();
    }
  });
  const setConfirming = (confirming: boolean): void => {
    const label: string = confirming ? `Confirm delete ${character.name}` : `Delete ${character.name}`;
    remove.dataset.danger = String(confirming);
    remove.setAttribute('aria-label', label);
    remove.title = label;
  };
  remove.addEventListener('blur', (): void => setConfirming(false));
  remove.addEventListener('click', (): void => {
    if (remove.dataset.danger !== 'true') {
      setConfirming(true);
      notifySprites(`Press the red button again to delete ${character.name}.`);
      return;
    }
    void deleteSprite(character);
  });
  return row;
}

let customizing: Character | undefined;

// A zip that was read but not stored yet, the animations ticked for it, and the thumbnail URLs to release.
let pending: Inspection | undefined;
let selected: Set<string> = new Set<string>();
let previewUrls: string[] = [];
const boxes: Map<string, HTMLInputElement> = new Map<string, HTMLInputElement>();

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function closeImport(focus?: HTMLElement): void {
  pending = undefined;
  selected = new Set<string>();
  boxes.clear();
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
  chooseList.replaceChildren();
  showView('main');
  focus?.focus();
}

function openPrompt(next: Inspection): void {
  closeImport();
  pending = next;
  element('prompt-title').textContent = `Import ${next.name}`;
  const unusable: number = next.candidates.filter((candidate: Candidate): boolean => candidate.problem !== undefined).length;
  element('prompt-count').textContent = `${plural(next.candidates.length, 'extra animation')} found besides Walk, Idle and Sleep${unusable > 0 ? `, ${unusable} that cannot be used` : ''}.`;
  showView('prompt');
  importEverything.focus();
}

async function complete(target: Inspection, keys: ReadonlySet<string>, skipped: number): Promise<void> {
  for (const control of [importEverything, importChoose, chooseImport]) control.disabled = true;
  try {
    const { character, added, note }: ImportResult = await target.finish(keys, skipped);
    closeImport(spritesImport);
    renderSprites();
    if (added) host.reloadChoices();
    notifySprites(added ? `Imported ${character.name}.${note ? ` ${note}` : ''}` : `${character.name} is already imported.`);
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  } finally {
    for (const control of [importEverything, importChoose, chooseImport]) control.disabled = false;
  }
}

function chooseRow(candidate: Candidate, locked: boolean): HTMLLIElement {
  const item: HTMLLIElement = document.createElement('li');
  item.dataset.label = candidate.label.toLowerCase();
  item.className = locked ? 'locked' : candidate.problem ? 'unusable' : '';
  const box: HTMLInputElement = document.createElement('input');
  box.type = 'checkbox';
  box.checked = locked || selected.has(candidate.key);
  box.disabled = locked || candidate.problem !== undefined;
  const text: HTMLSpanElement = document.createElement('span');
  const detail: HTMLSpanElement = document.createElement('span');
  detail.className = 'detail';
  detail.textContent = candidate.problem ?? `${plural(candidate.frames, 'frame')} · ${Math.ceil(candidate.bytes / 1024)} KB${locked ? ' · always kept' : ''}`;
  text.append(candidate.label, document.createElement('br'), detail);
  let thumb: HTMLElement;
  if (candidate.preview) {
    const url: string = URL.createObjectURL(candidate.preview.blob);
    previewUrls.push(url);
    thumb = createThumb({ path: url, width: candidate.preview.width, height: candidate.preview.height, columns: candidate.preview.columns, row: candidate.preview.row }, 32, candidate.preview.bounds);
  } else {
    thumb = document.createElement('span');
  }
  const label: HTMLLabelElement = document.createElement('label');
  label.append(box, thumb, text);
  item.append(label);
  if (!locked && !candidate.problem) {
    boxes.set(candidate.key, box);
    box.addEventListener('change', (): void => {
      if (box.checked) selected.add(candidate.key);
      else selected.delete(candidate.key);
      refreshChoose();
    });
  }
  return item;
}

// Totals, the disabled state of boxes that would pass the 1 MB limit, and the Select all label.
function refreshChoose(): void {
  if (!pending) return;
  const count: number = selected.size + pending.required.length;
  chooseTotal.textContent = `${count} selected · ${Math.ceil(pending.bytesFor(selected) / 1024)} KB of ${MAX_PACK_BYTES / 1024} KB`;
  chooseImport.textContent = `Import ${count}`;
  for (const [key, box] of boxes) {
    const over: boolean = !selected.has(key) && pending.bytesFor(new Set<string>([...selected, key])) > MAX_PACK_BYTES;
    box.disabled = over;
    box.title = over ? `Over the ${MAX_PACK_BYTES / 1024 / 1024} MB limit` : '';
  }
  const fitting: Set<string> = pending.everything().keys;
  chooseAll.disabled = fitting.size === 0;
  chooseAll.textContent = fitting.size > 0 && [...fitting].every((key: string): boolean => selected.has(key)) ? 'Clear' : 'Select all';
}

function openChoose(): void {
  if (!pending) return;
  const target: Inspection = pending;
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
  boxes.clear();
  element('choose-sub').textContent = `${target.name} · ${plural(target.candidates.length, 'extra animation')}`;
  const sorted: Candidate[] = [...target.candidates].sort((a: Candidate, b: Candidate): number => a.label.localeCompare(b.label));
  chooseList.replaceChildren(...target.required.map((candidate: Candidate): HTMLLIElement => chooseRow(candidate, true)), ...sorted.map((candidate: Candidate): HTMLLIElement => chooseRow(candidate, false)));
  chooseFilter.value = '';
  filterChoose();
  refreshChoose();
  showView('choose');
  chooseAll.focus();
}

function filterChoose(): void {
  const query: string = chooseFilter.value.trim().toLowerCase();
  let shown: number = 0;
  for (const item of Array.from(chooseList.children) as HTMLLIElement[]) {
    item.hidden = !(item.dataset.label ?? '').includes(query);
    if (!item.hidden) shown++;
  }
  element('choose-empty').hidden = shown > 0;
}

importEverything.addEventListener('click', (): void => {
  if (!pending) return;
  const { keys, skipped }: { keys: Set<string>; skipped: number } = pending.everything();
  void complete(pending, keys, skipped);
});
importChoose.addEventListener('click', openChoose);
element('import-cancel').addEventListener('click', (): void => closeImport(spritesImport));
element('prompt-back').addEventListener('click', (): void => closeImport(spritesImport));
element('choose-cancel').addEventListener('click', (): void => closeImport(spritesImport));
element('choose-back').addEventListener('click', (): void => {
  showView('prompt');
  importChoose.focus();
});
chooseImport.addEventListener('click', (): void => {
  if (pending) void complete(pending, selected, 0);
});
chooseFilter.addEventListener('input', filterChoose);
chooseAll.addEventListener('click', (): void => {
  if (!pending) return;
  selected = chooseAll.textContent === 'Clear' ? new Set<string>() : new Set<string>(pending.everything().keys);
  for (const [key, box] of boxes) box.checked = selected.has(key);
  refreshChoose();
});

customizeSpeed.replaceChildren(...SPEEDS.map((speed: number): HTMLOptionElement => new Option(speed === 1 ? '1× (normal)' : `${speed}×`, String(speed))));

function fillAnimations(select: HTMLSelectElement, choices: AnimationChoice[], value: string): void {
  select.replaceChildren(...choices.map((choice: AnimationChoice): HTMLOptionElement => new Option(choice.label, choice.value)));
  select.value = value;
}

// Shows what the sprite plays with now.
function paintCustomize(): void {
  if (!customizing) return;
  const choices: AnimationChoice[] = animationChoices(customizing);
  customizeSpeed.value = String(resolveSpeed(customizing));
  for (const state of STATES) fillAnimations(customizeStates[state], choices, defaultAnimation(customizing, state));
}

type View = 'main' | 'prompt' | 'choose' | 'customize';

const VIEWS: Record<View, { page: HTMLElement; title: string }> = {
  main: { page: spritesMain, title: 'sprites-title' },
  prompt: { page: promptPage, title: 'prompt-title' },
  choose: { page: choosePage, title: 'choose-title' },
  customize: { page: customizePage, title: 'customize-title' }
};

// One page of the popup at a time; the dialog is named after the page that shows.
function showView(view: View): void {
  for (const [name, { page }] of Object.entries(VIEWS)) page.hidden = name !== view;
  spritesPopup.setAttribute('aria-labelledby', VIEWS[view].title);
}

function openCustomize(character: Character): void {
  customizing = character;
  customizeTitle.textContent = `Customize ${character.name}`;
  showView('customize');
  paintCustomize();
  customizeSpeed.focus();
}

function closeCustomize(): void {
  const character: Character | undefined = customizing;
  customizing = undefined;
  showView('main');
  if (!character) return;
  renderSprites();
  spritesList.querySelector<HTMLButtonElement>(`li[data-id="${String(character.id)}"] [data-action="customize"]`)?.focus();
}

async function saveCustomize(next: SpriteSettings, focus: HTMLElement): Promise<void> {
  const character: Character | undefined = customizing;
  if (!character) return;
  customizeFields.disabled = true;
  try {
    await host.saveSettings(character, next);
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  } finally {
    customizeFields.disabled = false;
    paintCustomize();
    focus.focus();
  }
}

for (const select of [customizeSpeed, ...STATES.map((state: State): HTMLSelectElement => customizeStates[state])]) {
  select.addEventListener('change', (): void => {
    void saveCustomize(compactSettings({
      speed: Number(customizeSpeed.value), work: customizeStates.work.value, blocked: customizeStates.blocked.value,
      waiting: customizeStates.waiting.value, done: customizeStates.done.value
    }), select);
  });
}
element('customize-reset').addEventListener('click', (): void => { void saveCustomize({}, customizeSpeed); });
element('customize-back').addEventListener('click', closeCustomize);

function renderSprites(): void {
  spritesEmpty.hidden = userCharacters.length !== 0;
  spritesList.replaceChildren(...userCharacters.map(spriteRow));
}

async function renameSprite(character: Character, requested: string): Promise<void> {
  try {
    await renamePack(character, requested);
    host.refreshCompanions(character);
    host.refreshPicker();
    renderSprites();
    notifySprites(`Renamed to ${character.name}.`);
    spritesList.querySelector<HTMLButtonElement>(`li[data-id="${String(character.id)}"] button`)?.focus();
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  }
}

async function deleteSprite(character: Character): Promise<void> {
  try {
    await deletePack(character);
    await host.clearAgentDefaults(character);
    host.reloadChoices();
    host.refreshPicker();
    renderSprites();
    notifySprites(`Deleted ${character.name}.`);
    spritesImport.focus();
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  }
}
