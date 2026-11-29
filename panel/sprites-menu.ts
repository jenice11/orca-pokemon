import { userCharacters, type Character } from './characters.ts';
import { createThumb, element } from './dom.ts';
import { PACK_ANIMATIONS, type PackAnimationName } from './pack.ts';
import { deletePack, importSprites, renamePack, type ImportResult } from './user-sprites.ts';

// What the menu needs from the panel: the companions and the picker live in main.ts.
export interface SpritesMenuHost {
  // Companions read their saved sprite choice again (a deleted pack falls back, a returned pack is used again).
  reloadChoices(): void;
  // The name of a sprite changed: companions using it redraw.
  refreshCompanions(character: Character): void;
  // The sprite list changed: the picker redraws if it is open.
  refreshPicker(): void;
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
    const { character, added, note }: ImportResult = await importSprites(files);
    renderSprites();
    if (added) host.reloadChoices();
    notifySprites(added ? `Imported ${character.name}.${note ? ` ${note}` : ''}` : `${character.name} is already imported.`);
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  } finally {
    spritesImport.disabled = false;
  }
});
spritesPopup.addEventListener('beforetoggle', (event: Event): void => {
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
  const remove: HTMLButtonElement = iconButton(`Delete ${character.name}`, ICON_TRASH);
  const nameRow: HTMLDivElement = document.createElement('div');
  nameRow.className = 'sprite-name-row';
  nameRow.append(nameText, rename, remove);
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
    host.reloadChoices();
    host.refreshPicker();
    renderSprites();
    notifySprites(`Deleted ${character.name}.`);
    spritesImport.focus();
  } catch (error: unknown) {
    notifySprites(error instanceof Error ? error.message : String(error), true);
  }
}
