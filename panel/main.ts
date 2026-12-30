import { agentState, choiceKey, defaultPokemon, needsYou, type AgentRow, type Roster } from '../model.ts';
import { allCharacters, animationChoices, findCharacter, sheetFor, type AnimationChoice, type Character } from './characters.ts';
import { AGENT_DEFAULTS_KEY, agentDefaultId, agentKey, dropAgentDefaults, parseAgentDefaults, replaceAgentDefaults } from './agent-default.ts';
import { createThumb, element } from './dom.ts';
import { POKEMON, type SpriteAnimation } from './sprites.ts';
import { notifySprites, setupSpritesMenu } from './sprites-menu.ts';
import { SETTINGS_KEY, STATES, STATE_LABELS, STATE_OF, compactSettings, defaultAnimation, parseSettings, pickAnimation, replaceSettings, resolveSpeed, type SpriteSettings, type State } from './sprite-settings.ts';
import { loadUserCharacters } from './user-sprites.ts';
import { setupAudioVisualizer, type AudioBridge, type AudioVisualizer } from './audio.ts';
import { updateAudioTheme } from './audio-theme.ts';
import { laneSizes, moveOrder, orderedIds, parseOrder, reconcileOrder, type OrderItem, type SortMode } from './order.ts';

interface FrameApi {
  host: { has(method: string): boolean; call(method: string, params: unknown): Promise<unknown> };
  plugin: AudioBridge;
  on(event: string, handler: (payload: unknown) => void): unknown;
  storage: { onDidChange(handler: (event: { key: string }) => void): unknown };
}

interface Companion {
  row: AgentRow;
  // The row in the name list, and the sprite's place in the repo's scene.
  card: HTMLElement;
  perch: HTMLElement;
  title: HTMLElement;
  open: HTMLButtonElement;
  cry: HTMLElement;
  agentBadge: HTMLButtonElement;
  status: HTMLElement;
  dialogue: HTMLElement;
  focus: HTMLButtonElement;
  select: HTMLButtonElement;
  grip: HTMLButtonElement;
  sprite: HTMLElement;
  species: Character;
  // The agent's own animation per state. A state without an entry plays the sprite's default.
  overrides: Partial<Record<State, string>>;
  animation: Animation | null;
  inView: boolean;
  saving: boolean;
  choiceRevision: number;
  storageKey: string;
  disposed: boolean;
}

interface ProjectGroup {
  id: string;
  name: string;
  storageKey: string;
  section: HTMLElement;
  body: HTMLElement;
  field: HTMLElement;
  list: HTMLElement;
  dots: HTMLElement;
  title: HTMLElement;
  count: HTMLElement;
  toggle: HTMLButtonElement;
  grip: HTMLButtonElement;
  disposed: boolean;
}

declare const orca: FrameApi;

const list: HTMLElement = element('agents');
const errorBox: HTMLElement = element('error');
const summary: HTMLElement = element('summary');
const needsYouButton: HTMLButtonElement = element('needs-you');
const moreMenu: HTMLElement = element('more-menu');
const moreButton: HTMLButtonElement = element('more-button');
const refreshButton: HTMLButtonElement = element('refresh');
const motionButton: HTMLButtonElement = element('motion');
const sortSelect: HTMLSelectElement = element('agent-sort');
const filterSelect: HTMLSelectElement = element('agent-filter');
const viewButton: HTMLButtonElement = element('view-options-button');
const viewPanel: HTMLElement = element('view-options');
const clearFilter: HTMLButtonElement = element('clear-filter');
const activeFilterLabel: HTMLElement = element('active-filter-label');
const orderAnnouncement: HTMLElement = element('order-announcement');
const workspaceTooltip: HTMLElement = element('workspace-tooltip');
const workspaceTooltipText: HTMLElement = element('workspace-tooltip-text');
const speciesPanel: HTMLElement = element('species-panel');
speciesPanel.tabIndex = -1;
const speciesSearch: HTMLInputElement = element('species-search');
const speciesResults: HTMLElement = element('species-results');
const speciesEmpty: HTMLElement = element('species-empty');
const battleMenu: HTMLElement = element('battle-menu');
const battleFight: HTMLButtonElement = element('battle-fight');
const battlePokemon: HTMLButtonElement = element('battle-pokemon');
const battleAnimations: HTMLElement = element('battle-animations');
const animStates: HTMLElement = element('anim-states');
const animSearch: HTMLInputElement = element('anim-search');
const animList: HTMLElement = element('anim-list');
const animEmpty: HTMLElement = element('anim-empty');
const battleSpecies: HTMLElement = element('battle-species');
let speciesOwner: Companion | undefined;
let speciesMatches: Character[] = [];
let speciesIndex: number = 0;
let animState: State = 'work';
let animMatches: AnimationChoice[] = [];
let animIndex: number = 0;
const orderKey: string = 'cards.order.v1';
const projectOrderKey: string = 'projects.order.v1';
const companions: Map<string, Companion> = new Map<string, Companion>();
const projects: Map<string, ProjectGroup> = new Map();
const reducedMotion: MediaQueryList = matchMedia('(prefers-reduced-motion: reduce)');
const labels: Record<AgentRow['state'], string> = {
  working: 'Working', blocked: 'Needs help', waiting: 'Needs help', done: 'Done', unknown: 'Unknown'
};
let paused: boolean = reducedMotion.matches;
let refreshing: boolean = false;
let refreshAgain: boolean = false;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let statusRevision: number = 0;
let rosterStale: boolean = false;
let lastRosterSignature: string = '';
let forceRoster: boolean = false;
let rosterError: string = '';
let operationError: string = '';
let orderError: string = '';
let orderLoadError: string = '';
let manualOrder: string[] = [];
let projectOrder: string[] = [];
let orderLoaded: boolean = false;
let cardOrderWritable: boolean = false;
let projectOrderWritable: boolean = false;
let orderRevision: number = 0;
let orderSaving: boolean = false;
const orderSavePending: Set<string> = new Set();
const orderDirty: Set<string> = new Set();
let orderReloadPending: boolean = false;
let sortMode: SortMode = 'manual';
let statusFilter: 'all' | 'working' | 'blocked' | 'done' = 'all';
let sortRequested: boolean = false;
let dragged: Companion | undefined;
let draggedProject: ProjectGroup | undefined;
let tooltipOwner: Companion | undefined;
let tooltipDelay: ReturnType<typeof setTimeout> | undefined;
let audioVisualizer: AudioVisualizer | undefined;
// The order key of the agent the red number went to last.
let lastAsked: string = '';
const cardCompanions: WeakMap<Element, Companion> = new WeakMap();
const viewObserver: IntersectionObserver | undefined = typeof IntersectionObserver === 'undefined' ? undefined
  : new IntersectionObserver((entries: IntersectionObserverEntry[]): void => {
    for (const entry of entries) {
      const companion: Companion | undefined = cardCompanions.get(entry.target);
      if (!companion) continue;
      // A card without a box is hidden by a filter or collapse; that case already pauses and resumes synchronously.
      companion.inView = entry.isIntersecting || entry.boundingClientRect.height === 0;
      syncSpriteMotion(companion);
    }
  }, { rootMargin: '80px' });
const statusUpdates: Map<string, { revision: number; state: AgentRow['state'] }> = new Map();
const fieldObserver: ResizeObserver | undefined = typeof ResizeObserver === 'undefined' ? undefined
  : new ResizeObserver((): void => { for (const project of projects.values()) layoutField(project); });

function showError(error: unknown): void {
  operationError = error instanceof Error ? error.message : String(error);
  paintError();
}

function closeSpecies(restore: boolean = false): void {
  const owner: Companion | undefined = speciesOwner;
  speciesOwner = undefined;
  speciesPanel.setAttribute('aria-busy', 'false');
  element('battle-save-status').textContent = '';
  animList.replaceChildren();
  owner?.select.setAttribute('aria-expanded', 'false');
  if (speciesPanel.matches(':popover-open')) speciesPanel.hidePopover();
  if (restore && owner && !owner.disposed && !owner.card.closest('[hidden]')) owner.select.focus({ preventScroll: true });
}

const STAR_ICON: string = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26"/></svg>';
const GRIP_ICON: string = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" /></svg>';
const CHEVRON_ICON: string = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';

// The scenes follow the clock: day during working hours, 9am to 6pm, and night the rest.
function paintSky(): void {
  const hour: number = new Date().getHours();
  document.documentElement.classList.toggle('night', hour < 9 || hour >= 18);
}

// A sprite needs about this much room across.
const PERCH_WIDTH: number = 60;

// Stands the sprites in lanes, in the order of the name list. Filtered-out sprites wait hidden in the last lane.
function layoutField(project: ProjectGroup): void {
  const members: Companion[] = Array.from(project.list.children, (card: Element): Companion => cardCompanions.get(card)!);
  const shown: Companion[] = members.filter((companion: Companion): boolean => !companion.card.hidden);
  const order: Companion[] = [...shown, ...members.filter((companion: Companion): boolean => !shown.includes(companion))];
  // A collapsed scene has no width; the observer lays it out again once it has one.
  const sizes: number[] = laneSizes(shown.length, Math.floor((project.field.clientWidth || 180) / PERCH_WIDTH));
  const lanes: number = Math.max(1, sizes.length);
  while (project.field.children.length < lanes) {
    const lane: HTMLElement = document.createElement('div');
    lane.className = 'lane';
    lane.innerHTML = '<span class="ground" aria-hidden="true"></span><div class="perches"></div>';
    project.field.append(lane);
  }
  let next: number = 0;
  for (let index: number = 0; index < lanes; index++) {
    const row: Element = project.field.children[index].lastElementChild!;
    const size: number = index === lanes - 1 ? order.length - next : sizes[index];
    // Only misplaced sprites move, so a focused one keeps its focus.
    for (let slot: number = 0; slot < size; slot++, next++) {
      if (row.children[slot] !== order[next].perch) row.insertBefore(order[next].perch, row.children[slot] ?? null);
    }
  }
  while (project.field.children.length > lanes) project.field.lastElementChild!.remove();
}

// Points out one agent: its full line shows over its sprite, and the others step back.
function spotlight(companion: Companion | undefined): void {
  for (const other of companions.values()) {
    const lit: boolean = other === companion;
    other.card.classList.toggle('lit', lit);
    other.perch.classList.toggle('lit', lit);
  }
  for (const project of projects.values()) project.field.classList.toggle('spotlit', companion?.row.projectId === project.id);
  if (!companion) return;
  const field: DOMRect = projects.get(companion.row.projectId)!.field.getBoundingClientRect();
  const perch: DOMRect = companion.perch.getBoundingClientRect();
  if (!perch.width) return;
  // Centred on the sprite, kept inside the scene.
  companion.dialogue.style.maxWidth = `${field.width - 8}px`;
  const width: number = companion.dialogue.offsetWidth;
  const centre: number = perch.left + perch.width / 2;
  const left: number = Math.max(field.left + 4, Math.min(centre - width / 2, field.right - 4 - width));
  companion.dialogue.style.left = `${left - perch.left}px`;
  companion.dialogue.style.setProperty('--tail', `${Math.max(8, Math.min(centre - left, width - 8))}px`);
}

async function focusAgent(companion: Companion): Promise<void> {
  try {
    await orca.plugin.request('focus', { id: companion.row.id });
    operationError = '';
    paintError();
  } catch (error: unknown) { showError(error); }
}

// The red number walks the agents that need you, top to bottom, and starts again after the last.
function focusNextAsking(): void {
  const cards: HTMLElement[] = Array.from(list.querySelectorAll<HTMLElement>('.agent-card'));
  const from: number = cards.findIndex((card: HTMLElement): boolean => card.dataset.orderKey === lastAsked);
  const next: HTMLElement | undefined = [...cards.slice(from + 1), ...cards.slice(0, from + 1)].find((card: HTMLElement): boolean => needsYou(card.dataset.state!));
  if (!next) return;
  lastAsked = next.dataset.orderKey!;
  void focusAgent(cardCompanions.get(next)!);
}

function createPin(owner: Companion, pokemon: Character): HTMLButtonElement {
  const pin: HTMLButtonElement = document.createElement('button');
  const label: string = `Use ${pokemon.name} for new ${owner.row.agent.trim()} agents`;
  pin.type = 'button';
  pin.className = 'species-pin';
  pin.tabIndex = -1;
  pin.title = label;
  pin.setAttribute('aria-label', label);
  pin.setAttribute('aria-pressed', String(agentDefaultId(owner.row.agent) === pokemon.id));
  pin.setAttribute('aria-disabled', String(owner.saving));
  pin.innerHTML = STAR_ICON;
  pin.addEventListener('click', (): void => { toggleAgentDefault(owner, pokemon); });
  return pin;
}

function toggleAgentDefault(owner: Companion, pokemon: Character): void {
  if (owner.saving || agentKey(owner.row.agent) === '') return;
  const pinned: boolean = agentDefaultId(owner.row.agent) === pokemon.id;
  void saveAgentDefault(owner.row.agent, pinned ? undefined : pokemon).catch(showError);
}

function renderSpecies(): void {
  const owner: Companion | undefined = speciesOwner;
  if (!owner) return;
  const optionFocused: boolean = speciesResults.contains(document.activeElement);
  speciesMatches = allCharacters().filter((character: Character): boolean => character.name.toLowerCase().includes(speciesSearch.value.trim().toLowerCase()));
  speciesIndex = Math.max(0, Math.min(speciesIndex, speciesMatches.length - 1));
  speciesResults.replaceChildren();
  const pinnable: boolean = agentKey(owner.row.agent) !== '';
  speciesMatches.forEach((pokemon: Character, index: number): void => {
    const row: HTMLDivElement = document.createElement('div');
    row.className = 'species-row';
    row.role = 'presentation';
    const option: HTMLButtonElement = document.createElement('button');
    option.type = 'button';
    option.id = `species-option-${pokemon.id}`;
    option.role = 'option';
    option.tabIndex = -1;
    option.setAttribute('aria-selected', String(pokemon.id === owner.species.id));
    option.setAttribute('aria-disabled', String(owner.saving));
    option.classList.toggle('active', index === speciesIndex);
    option.append(createThumb(pokemon.animations.idle, 24), `${pokemon.name}${pokemon.id === owner.species.id ? ' ✓' : ''}`);
    option.addEventListener('click', (): void => { void saveSpecies(owner, pokemon); });
    row.append(option);
    if (pinnable) row.append(createPin(owner, pokemon));
    speciesResults.append(row);
  });
  speciesEmpty.hidden = speciesMatches.length !== 0;
  const active: HTMLElement | null = speciesResults.children[speciesIndex]?.firstElementChild as HTMLElement | undefined ?? null;
  if (active) {
    speciesSearch.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else speciesSearch.removeAttribute('aria-activedescendant');
  if (optionFocused) speciesSearch.focus({ preventScroll: true });
}

function openSpecies(companion: Companion): void {
  if (companion.disposed || companion.select.disabled) return;
  if (speciesOwner === companion) { closeSpecies(true); return; }
  if (companion.saving) return;
  closeSpecies();
  hideWorkspaceTooltip();
  speciesOwner = companion;
  speciesSearch.value = '';
  speciesIndex = Math.max(0, allCharacters().indexOf(companion.species));
  companion.select.setAttribute('aria-expanded', 'true');
  showBattlePage('menu');
  speciesPanel.showPopover();
  renderSpecies();
  positionBattleMenu();
  battleFight.focus({ preventScroll: true });
}

function positionBattleMenu(): void {
  const companion: Companion | undefined = speciesOwner;
  if (!companion) return;
  const bounds: DOMRect = list.parentElement!.getBoundingClientRect();
  const anchor: DOMRect = companion.select.getBoundingClientRect();
  // The full width of the list with the same 8 px on both sides, at any panel width.
  speciesPanel.style.width = `${Math.max(0, bounds.width - 16)}px`;
  speciesPanel.style.maxHeight = `${Math.max(0, bounds.height - 16)}px`;
  speciesPanel.style.left = `${bounds.left + 8}px`;
  const height: number = speciesPanel.offsetHeight;
  const below: number = anchor.bottom + 6;
  const above: number = anchor.top - height - 6;
  const top: number = below + height <= bounds.bottom - 8 ? below : above;
  speciesPanel.style.top = `${Math.max(bounds.top + 8, Math.min(top, bounds.bottom - height - 8))}px`;
}

function paintSaveStatus(companion: Companion, message: string, busy: boolean = false): void {
  if (speciesOwner !== companion) return;
  const status: HTMLElement = element('battle-save-status');
  status.textContent = message;
  speciesPanel.setAttribute('aria-busy', String(busy));
  if (speciesPanel.matches(':popover-open')) positionBattleMenu();
}

function showBattlePage(page: 'menu' | 'species' | 'animations'): void {
  const owner: Companion | undefined = speciesOwner;
  if (!owner) return;
  battleMenu.hidden = page !== 'menu';
  battleAnimations.hidden = page !== 'animations';
  battleSpecies.hidden = page !== 'species';
  if (page === 'animations') {
    renderAnimations();
    animSearch.focus({ preventScroll: true });
  } else if (page === 'species') {
    renderSpecies();
    speciesSearch.focus({ preventScroll: true });
  } else battleFight.focus({ preventScroll: true });
  if (speciesPanel.matches(':popover-open')) positionBattleMenu();
}

for (const state of STATES) {
  const button: HTMLButtonElement = document.createElement('button');
  button.type = 'button';
  button.dataset.state = state;
  button.append(STATE_LABELS[state], document.createElement('small'));
  animStates.append(button);
}

function renderAnimationList(owner: Companion): void {
  const choices: AnimationChoice[] = animationChoices(owner.species);
  const standard: string = defaultAnimation(owner.species, animState);
  const current: string = pickAnimation(owner.species, animState, owner.overrides[animState]);
  const query: string = animSearch.value.trim().toLowerCase();
  animMatches = choices.filter((choice: AnimationChoice): boolean => choice.label.toLowerCase().includes(query));
  animIndex = Math.max(0, Math.min(animIndex, animMatches.length - 1));
  animList.replaceChildren();
  animMatches.forEach((choice: AnimationChoice, index: number): void => {
    const option: HTMLButtonElement = document.createElement('button');
    option.type = 'button';
    option.id = `anim-option-${index}`;
    option.dataset.value = choice.value;
    option.role = 'option';
    option.tabIndex = -1;
    option.setAttribute('aria-selected', String(choice.value === current));
    option.setAttribute('aria-disabled', String(owner.saving));
    // Each tile plays its own animation; Tumble travels less so it stays in view.
    const preview: HTMLSpanElement = document.createElement('span');
    preview.className = 'preview';
    preview.setAttribute('aria-hidden', 'true');
    const sprite: HTMLSpanElement = document.createElement('span');
    sprite.className = 'sprite';
    preview.append(sprite);
    // Start at the timeline's zero, so a rebuilt grid carries on instead of jumping back to the first frame.
    const playing: Animation | null = playSprite(sprite, owner.species, choice.value, resolveSpeed(owner.species), false, 8);
    if (playing) playing.startTime = 0;
    option.append(preview, choice.label);
    if (choice.value === standard) {
      const tag: HTMLSpanElement = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'default';
      option.append(tag);
    }
    if (choice.value === current) {
      const tick: HTMLSpanElement = document.createElement('span');
      tick.className = 'tick';
      tick.textContent = '✓';
      tick.setAttribute('aria-hidden', 'true');
      option.append(tick);
    }
    option.addEventListener('click', (): void => {
      animIndex = index;
      void saveAnimation(owner, animState, choice.value);
    });
    animList.append(option);
  });
  animEmpty.hidden = animMatches.length !== 0;
  markActiveAnimation();
}

// Moving the cursor only marks a tile, so the previews do not restart.
function markActiveAnimation(): void {
  Array.from(animList.children).forEach((option: Element, index: number): void => { option.classList.toggle('active', index === animIndex); });
  const active: HTMLElement | null = animList.children[animIndex] as HTMLElement | undefined ?? null;
  if (active) {
    animSearch.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else animSearch.removeAttribute('aria-activedescendant');
}

// The state buttons and the grid of previews for the chosen state.
function renderAnimations(): void {
  const owner: Companion | undefined = speciesOwner;
  if (!owner) return;
  const choices: AnimationChoice[] = animationChoices(owner.species);
  const labelOf = (value: string): string => choices.find((choice: AnimationChoice): boolean => choice.value === value)!.label;
  for (const button of Array.from(animStates.children) as HTMLButtonElement[]) {
    const state: State = button.dataset.state as State;
    button.setAttribute('aria-pressed', String(state === animState));
    button.querySelector('small')!.textContent = labelOf(pickAnimation(owner.species, state, owner.overrides[state]));
  }
  renderAnimationList(owner);
  if (speciesPanel.matches(':popover-open')) positionBattleMenu();
}

battleFight.addEventListener('click', (): void => {
  if (!speciesOwner) return;
  animState = STATE_OF[speciesOwner.row.state];
  animSearch.value = '';
  animIndex = Math.max(0, animationChoices(speciesOwner.species).findIndex((choice: AnimationChoice): boolean => choice.value === pickAnimation(speciesOwner!.species, animState, speciesOwner!.overrides[animState])));
  showBattlePage('animations');
});
battlePokemon.addEventListener('click', (): void => { showBattlePage('species'); });

animStates.addEventListener('click', (event: MouseEvent): void => {
  const button: HTMLButtonElement | null = event.target instanceof Element ? event.target.closest('button') : null;
  if (!button || !speciesOwner) return;
  animState = button.dataset.state as State;
  animSearch.value = '';
  animIndex = Math.max(0, animationChoices(speciesOwner.species).findIndex((choice: AnimationChoice): boolean => choice.value === pickAnimation(speciesOwner!.species, animState, speciesOwner!.overrides[animState])));
  renderAnimations();
  button.focus({ preventScroll: true });
});
animSearch.addEventListener('input', (): void => {
  animIndex = 0;
  if (speciesOwner) renderAnimationList(speciesOwner);
});

// Choosing the animation that is already the sprite's default clears the agent's own choice, so it follows the default.
async function saveAnimation(companion: Companion, state: State, value: string): Promise<void> {
  if (companion.disposed || companion.saving) return;
  const stored: string = value === defaultAnimation(companion.species, state) ? '' : value;
  let failed: boolean = false;
  companion.saving = true;
  paintSaveStatus(companion, 'Saving…', true);
  companion.choiceRevision++;
  renderAnimations();
  try {
    if (!companion.storageKey) companion.storageKey = await choiceKey(companion.row.id);
    await orca.host.call('storage.set', { key: `${companion.storageKey}.${state}`, value: stored });
    if (companion.disposed) return;
    if (stored === '') delete companion.overrides[state];
    else companion.overrides[state] = stored;
    if (!paused && !reducedMotion.matches && STATE_OF[companion.row.state] === state) {
      companion.focus.classList.add('selection-hop');
      companion.focus.addEventListener('animationend', (): void => {
        companion.focus.classList.remove('selection-hop');
      }, { once: true });
    }
    operationError = '';
    paintError();
  } catch (error: unknown) {
    if (!companion.disposed) {
      failed = true;
      showError(error);
      paintSaveStatus(companion, 'Save failed. Try again.');
    }
  } finally {
    companion.saving = false;
    if (!companion.disposed) {
      if (!failed) paintSaveStatus(companion, '');
      animateSprite(companion);
      if (speciesOwner === companion) {
        renderAnimations();
        if (speciesPanel.contains(document.activeElement) || document.activeElement === document.body) animSearch.focus({ preventScroll: true });
      }
      void loadChoice(companion);
    }
  }
}

async function saveSpecies(companion: Companion, next: Character): Promise<void> {
  if (companion.disposed || companion.saving) return;
  companion.saving = true;
  paintSaveStatus(companion, 'Saving…', true);
  companion.choiceRevision++;
  renderSpecies();
  try {
    if (!companion.storageKey) companion.storageKey = await choiceKey(companion.row.id);
    await orca.host.call('storage.set', { key: companion.storageKey, value: next.id });
    if (companion.disposed) return;
    companion.species = next;
    companion.select.title = `Change Pokémon: ${next.name}`;
    animateSprite(companion);
    operationError = '';
    paintError();
    if (speciesOwner === companion) closeSpecies(speciesPanel.contains(document.activeElement));
  } catch (error: unknown) {
    if (!companion.disposed) {
      showError(error);
      paintSaveStatus(companion, 'Save failed. Try again.');
    }
  } finally {
    companion.saving = false;
    if (speciesOwner === companion) renderSpecies();
    if (!companion.disposed) void loadChoice(companion);
  }
}

speciesSearch.addEventListener('input', (): void => { speciesIndex = 0; renderSpecies(); });
// A saved choice that names a pack that is gone falls back to the default; one that names a pack that came back is used again.
function reloadChoices(): void {
  for (const companion of companions.values()) {
    if (!companion.saving) void loadChoice(companion);
  }
}

function refreshCompanions(character: Character): void {
  for (const companion of companions.values()) {
    if (companion.species !== character) continue;
    companion.select.title = `Change Pokémon: ${character.name}`;
    animateSprite(companion);
  }
}

function refreshPicker(): void {
  if (speciesOwner) renderSpecies();
}

// Settings belong to the sprite, so one saved change redraws every companion that uses it.
async function loadSettings(): Promise<void> {
  const stored: { value: unknown } = await orca.host.call('storage.get', { key: SETTINGS_KEY }) as { value: unknown };
  replaceSettings(parseSettings(stored.value));
  for (const companion of companions.values()) animateSprite(companion);
}

async function loadAgentDefaults(): Promise<void> {
  const stored: { value: unknown } = await orca.host.call('storage.get', { key: AGENT_DEFAULTS_KEY }) as { value: unknown };
  replaceAgentDefaults(parseAgentDefaults(stored.value));
}

// The star is for agents that start later, so one already here without a saved choice gets the sprite it shows saved.
// A saved choice is never overwritten, not even one naming a deleted sprite.
async function keepSprites(agent: string): Promise<void> {
  for (const companion of companions.values()) {
    if (agentKey(companion.row.agent) !== agentKey(agent)) continue;
    if (!companion.storageKey) companion.storageKey = await choiceKey(companion.row.id);
    const own: { value: unknown } = await orca.host.call('storage.get', { key: companion.storageKey }) as { value: unknown };
    if (own.value === null || own.value === undefined) await orca.host.call('storage.set', { key: companion.storageKey, value: companion.species.id });
  }
}

async function saveAgentDefault(agent: string, character: Character | undefined): Promise<void> {
  await keepSprites(agent);
  const stored: { value: unknown } = await orca.host.call('storage.get', { key: AGENT_DEFAULTS_KEY }) as { value: unknown };
  const latest: Map<string, string | number> = parseAgentDefaults(stored.value);
  if (character) latest.set(agentKey(agent), character.id);
  else latest.delete(agentKey(agent));
  await orca.host.call('storage.set', { key: AGENT_DEFAULTS_KEY, value: Object.fromEntries(latest) });
  replaceAgentDefaults(latest);
  refreshPicker();
}

// A deleted sprite takes its pins with it, so importing it again does not bring them back.
// A failure shows as the panel error and does not stop the delete from finishing.
async function clearAgentDefaults(character: Character): Promise<void> {
  try {
    const stored: { value: unknown } = await orca.host.call('storage.get', { key: AGENT_DEFAULTS_KEY }) as { value: unknown };
    const latest: Map<string, string | number> = parseAgentDefaults(stored.value);
    if (!dropAgentDefaults(latest, character.id)) return;
    await orca.host.call('storage.set', { key: AGENT_DEFAULTS_KEY, value: Object.fromEntries(latest) });
    replaceAgentDefaults(latest);
  } catch (error: unknown) {
    showError(error);
  }
}

async function saveSettings(character: Character, settings: SpriteSettings): Promise<void> {
  const stored: { value: unknown } = await orca.host.call('storage.get', { key: SETTINGS_KEY }) as { value: unknown };
  const latest: Map<string, SpriteSettings> = parseSettings(stored.value);
  const compact: SpriteSettings = compactSettings(settings);
  if (Object.keys(compact).length === 0) latest.delete(String(character.id));
  else latest.set(String(character.id), compact);
  await orca.host.call('storage.set', { key: SETTINGS_KEY, value: Object.fromEntries(latest) });
  replaceSettings(latest);
  refreshCompanions(character);
}

setupSpritesMenu({ reloadChoices, refreshCompanions, refreshPicker, saveSettings, clearAgentDefaults });

speciesPanel.addEventListener('keydown', (event: KeyboardEvent): void => {
  if (event.isComposing) return;
  if (event.target === speciesSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault();
    speciesIndex = (speciesIndex + (event.key === 'ArrowDown' ? 1 : -1) + speciesMatches.length) % (speciesMatches.length || 1);
    renderSpecies();
    speciesSearch.focus({ preventScroll: true });
  } else if (event.target === animSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp' || (!animSearch.value && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')))) {
    event.preventDefault();
    // Up and Down move by a row of the grid, Left and Right by one tile.
    const columns: number = getComputedStyle(animList).gridTemplateColumns.split(' ').length;
    const next: number = animIndex + (event.key === 'ArrowDown' ? columns : event.key === 'ArrowUp' ? -columns : event.key === 'ArrowRight' ? 1 : -1);
    if (next >= 0 && next < animMatches.length) animIndex = next;
    markActiveAnimation();
  } else if (event.key === 'Enter' && event.target === animSearch) {
    event.preventDefault();
    if (speciesOwner && animMatches[animIndex]) void saveAnimation(speciesOwner, animState, animMatches[animIndex].value);
  } else if (event.target instanceof HTMLButtonElement && (battleMenu.contains(event.target) || animStates.contains(event.target)) &&
      ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    const group: HTMLElement = animStates.contains(event.target) ? animStates : battleMenu;
    const buttons: HTMLButtonElement[] = Array.from(group.querySelectorAll<HTMLButtonElement>('button')).filter((button: HTMLButtonElement): boolean => !button.disabled);
    const index: number = buttons.indexOf(event.target);
    const direction: number = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
    buttons[(index + direction + buttons.length) % buttons.length]?.focus({ preventScroll: true });
  } else if (event.key === 'Enter' && event.target === speciesSearch) {
    event.preventDefault();
    if (!speciesOwner || !speciesMatches[speciesIndex]) return;
    if (event.shiftKey) toggleAgentDefault(speciesOwner, speciesMatches[speciesIndex]);
    else void saveSpecies(speciesOwner, speciesMatches[speciesIndex]);
  }
});
speciesPanel.addEventListener('pointerover', (event: PointerEvent): void => {
  const button: HTMLButtonElement | null = event.target instanceof Element ? event.target.closest('button') : null;
  if (button && !button.disabled && battleMenu.contains(button)) {
    button.focus({ preventScroll: true });
  }
});
document.addEventListener('pointerdown', (event: PointerEvent): void => {
  if (speciesOwner && event.target instanceof Node && !speciesPanel.contains(event.target) && !speciesOwner.select.contains(event.target)) closeSpecies();
});

function paintError(): void {
  errorBox.textContent = [operationError, rosterError, orderError, orderLoadError].filter(Boolean).join(' ');
  errorBox.hidden = !errorBox.textContent;
}

function hideWorkspaceTooltip(): void {
  clearTimeout(tooltipDelay);
  tooltipOwner?.agentBadge.removeAttribute('aria-describedby');
  tooltipOwner = undefined;
  workspaceTooltip.hidden = true;
}

function showWorkspaceTooltip(companion: Companion): void {
  clearTimeout(tooltipDelay);
  if (companion.disposed || companion.card.closest('[hidden]') || dragged || draggedProject) return;
  if (tooltipOwner !== companion) hideWorkspaceTooltip();
  tooltipOwner = companion;
  workspaceTooltipText.textContent = companion.row.agent;
  companion.agentBadge.setAttribute('aria-describedby', workspaceTooltip.id);
  const bounds: DOMRect = list.parentElement!.getBoundingClientRect();
  const anchor: DOMRect = companion.agentBadge.getBoundingClientRect();
  workspaceTooltip.style.width = 'max-content';
  workspaceTooltip.style.maxWidth = `${Math.min(360, Math.max(0, bounds.width - 16))}px`;
  workspaceTooltip.style.maxHeight = `${Math.max(0, bounds.height - 16)}px`;
  workspaceTooltip.hidden = false;
  const width: number = workspaceTooltip.offsetWidth;
  const height: number = workspaceTooltip.offsetHeight;
  const center: number = anchor.left + anchor.width / 2;
  const left: number = Math.max(bounds.left + 8, Math.min(center - width / 2, bounds.right - width - 8));
  const above: boolean = anchor.top - height - 6 >= bounds.top + 8 || anchor.top - bounds.top > bounds.bottom - anchor.bottom;
  workspaceTooltip.dataset.side = above ? 'top' : 'bottom';
  workspaceTooltip.style.left = `${left}px`;
  workspaceTooltip.style.top = `${Math.max(bounds.top + 8, Math.min(above ? anchor.top - height - 6 : anchor.bottom + 6, bounds.bottom - height - 8))}px`;
  workspaceTooltip.style.setProperty('--tooltip-arrow', `${Math.max(10, Math.min(center - left, width - 10))}px`);
}

function arrangeCards(resort: boolean = false): void {
  if (!orderLoaded) return;
  const byKey: Map<string, Companion> = new Map(Array.from(companions.values(), (companion: Companion): [string, Companion] => [companion.storageKey, companion]));
  const previousLength: number = manualOrder.length;
  manualOrder = reconcileOrder(manualOrder, Array.from(byKey.keys()));
  const items: OrderItem[] = Array.from(byKey, ([id, companion]: [string, Companion]): OrderItem => ({ id, title: companion.row.title, state: companion.row.state }));
  const projectKeys: string[] = orderedIds(items, manualOrder, 'manual').map((key: string): string => projects.get(byKey.get(key)!.row.projectId)!.storageKey);
  const previousProjectLength: number = projectOrder.length;
  projectOrder = reconcileOrder(projectOrder, projectKeys);
  const cardsChanged: boolean = manualOrder.length !== previousLength && cardOrderWritable;
  const projectsChanged: boolean = projectOrder.length !== previousProjectLength && projectOrderWritable;
  if (cardsChanged || projectsChanged) void saveManualOrder(cardsChanged, projectsChanged);
  const focused: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const groups: ProjectGroup[] = Array.from(projects.values()).sort((a: ProjectGroup, b: ProjectGroup): number => projectOrder.indexOf(a.storageKey) - projectOrder.indexOf(b.storageKey));
  for (let groupIndex: number = 0; groupIndex < groups.length; groupIndex++) {
    const group: ProjectGroup = groups[groupIndex];
    const members: OrderItem[] = items.filter((item: OrderItem): boolean => byKey.get(item.id)!.row.projectId === group.id);
    const keys: string[] = sortMode === 'manual' || resort ? orderedIds(members, manualOrder, sortMode) : Array.from(group.list.children, (card: Element): string => (card as HTMLElement).dataset.orderKey!);
    if (list.children[groupIndex] !== group.section) list.insertBefore(group.section, list.children[groupIndex] ?? null);
    group.title.textContent = group.name;
    group.grip.setAttribute('aria-label', `Rearrange ${group.name} project`);
    group.grip.disabled = false;
    group.grip.draggable = true;
    for (let index: number = 0; index < keys.length; index++) {
      const companion: Companion | undefined = byKey.get(keys[index]);
      if (!companion) continue;
      if (group.list.children[index] !== companion.card) group.list.insertBefore(companion.card, group.list.children[index] ?? null);
      const movable: boolean = sortMode === 'manual';
      companion.grip.disabled = !movable;
      companion.grip.draggable = movable;
    }
  }
  if (focused?.isConnected && document.activeElement !== focused) {
    const restore: HTMLElement | null = focused.closest('[hidden]') ? viewButton : focused instanceof HTMLButtonElement && focused.disabled ? focused.closest('.agent-card')?.querySelector('.species-picker') ?? null : focused;
    restore?.focus({ preventScroll: restore !== viewButton });
  }
  sortSelect.disabled = false;
  filterSelect.disabled = viewButton.disabled = false;
  sortSelect.title = sortMode === 'manual' ? 'Drag agents within projects. Drag project grips to arrange groups.' : 'Sort applies within each project. Choose Manual to rearrange agents; Refresh reapplies this sort.';
  updateVisibility();
}

async function loadManualOrder(): Promise<void> {
  const revision: number = ++orderRevision;
  try {
    const [cardsRead, projectsRead]: PromiseSettledResult<unknown>[] = await Promise.allSettled([orca.host.call('storage.get', { key: orderKey }), orca.host.call('storage.get', { key: projectOrderKey })]);
    if (revision !== orderRevision) return;
    if (dragged || draggedProject || orderDirty.size) { orderReloadPending = true; return; }
    cardOrderWritable = cardsRead.status === 'fulfilled';
    projectOrderWritable = projectsRead.status === 'fulfilled';
    if (cardsRead.status === 'fulfilled') {
      const result: unknown = cardsRead.value;
      manualOrder = parseOrder(result !== null && typeof result === 'object' && 'value' in result ? result.value : null);
    }
    if (projectsRead.status === 'fulfilled') {
      const result: unknown = projectsRead.value;
      projectOrder = parseOrder(result !== null && typeof result === 'object' && 'value' in result ? result.value : null);
    }
    const missing: string[] = [];
    if (!cardOrderWritable) missing.push('agent');
    if (!projectOrderWritable) missing.push('project');
    orderLoadError = missing.length ? `Could not load saved ${missing.join(' and ')} order. Moves stay local. Refresh to retry loading saved order.` : '';
  } catch {
    if (revision !== orderRevision) return;
    cardOrderWritable = projectOrderWritable = false;
    orderLoadError = 'Could not load saved agent and project order. Moves stay local. Refresh to retry loading saved order.';
  } finally {
    if (revision === orderRevision && !dragged && !draggedProject && !orderDirty.size) {
      orderLoaded = true;
      arrangeCards();
      paintError();
    }
  }
}

async function saveManualOrder(cardsChanged: boolean, projectsChanged: boolean): Promise<void> {
  if (cardsChanged && cardOrderWritable) { orderDirty.add(orderKey); orderSavePending.add(orderKey); }
  if (projectsChanged && projectOrderWritable) { orderDirty.add(projectOrderKey); orderSavePending.add(projectOrderKey); }
  if (orderSaving) return;
  for (const key of orderDirty) orderSavePending.add(key);
  orderSaving = true;
  try {
    while (orderSavePending.size) {
      const key: string = orderSavePending.values().next().value!;
      orderSavePending.delete(key);
      const snapshot: string[] = (key === orderKey ? manualOrder : projectOrder).slice();
      try {
        await orca.host.call('storage.set', { key, value: snapshot });
        if (!orderSavePending.has(key)) orderDirty.delete(key);
      } catch {
        orderError = 'Order changed here but could not be saved. Move an agent or project again to retry.';
      }
      if (!orderDirty.size) orderError = '';
      paintError();
    }
  } finally {
    orderSaving = false;
    if (orderReloadPending && !dragged && !draggedProject && !orderDirty.size) { orderReloadPending = false; void loadManualOrder(); }
  }
}

function finishDrag(): void {
  dragged = undefined;
  draggedProject = undefined;
  for (const companion of companions.values()) companion.card.classList.remove('dragging', 'drop-before', 'drop-after');
  for (const project of projects.values()) project.section.classList.remove('dragging', 'drop-before', 'drop-after');
  if (orderReloadPending && !orderSaving && !orderDirty.size) { orderReloadPending = false; void loadManualOrder(); }
}

function moveCompanion(source: Companion, target: Companion, after: boolean): void {
  if (!orderLoaded || sortMode !== 'manual' || source.disposed || target.disposed || source === target || source.row.projectId !== target.row.projectId) return;
  orderRevision++;
  manualOrder = moveOrder(manualOrder, source.storageKey, target.storageKey, after);
  arrangeCards();
  const visible: Element[] = Array.from(source.card.parentElement!.children).filter((card: Element): boolean => !(card as HTMLElement).hidden);
  orderAnnouncement.textContent = `${source.row.title} moved to position ${visible.indexOf(source.card) + 1} of ${visible.length} in ${projects.get(source.row.projectId)!.name}.`;
  void saveManualOrder(true, false);
}

function moveProject(source: ProjectGroup, target: ProjectGroup, after: boolean): void {
  if (!orderLoaded || source.disposed || target.disposed || source === target) return;
  orderRevision++;
  projectOrder = moveOrder(projectOrder, source.storageKey, target.storageKey, after);
  arrangeCards();
  const visible: Element[] = Array.from(list.children).filter((section: Element): boolean => !(section as HTMLElement).hidden);
  orderAnnouncement.textContent = `${source.name} project moved to position ${visible.indexOf(source.section) + 1} of ${visible.length}.`;
  void saveManualOrder(false, true);
}

function createProject(id: string, name: string, storageKey: string): ProjectGroup {
  const section: HTMLElement = document.createElement('section');
  section.className = 'project-group';
  section.dataset.orderKey = storageKey;
  section.innerHTML = '<div class="project-heading"><h2><button class="project-toggle" type="button" aria-expanded="true">' + CHEVRON_ICON + '<span class="project-name"></span><span class="project-count"></span><span class="project-dots" aria-hidden="true"></span></button></h2><button class="project-grip" type="button" title="Drag project to rearrange, or use Arrow Up and Arrow Down" disabled>' + GRIP_ICON + '</button></div><div class="project-body"><div class="field"></div><div class="project-agents"></div></div>';
  const project: ProjectGroup = {
    id, name, storageKey, section, disposed: false,
    body: section.querySelector('.project-body')!,
    field: section.querySelector('.field')!,
    dots: section.querySelector('.project-dots')!,
    list: section.querySelector('.project-agents')!,
    title: section.querySelector('.project-name')!,
    count: section.querySelector('.project-count')!,
    toggle: section.querySelector('.project-toggle')!,
    grip: section.querySelector('.project-grip')!
  };
  project.body.id = `project-agents-${storageKey.slice('pokemon.v1:'.length)}`;
  project.title.id = `project-title-${storageKey.slice('pokemon.v1:'.length)}`;
  section.setAttribute('aria-labelledby', project.title.id);
  project.toggle.setAttribute('aria-controls', project.body.id);
  fieldObserver?.observe(project.field);
  project.grip.setAttribute('aria-label', `Rearrange ${name} project`);
  project.toggle.addEventListener('click', (): void => {
    hideWorkspaceTooltip();
    project.body.hidden = !project.body.hidden;
    project.toggle.setAttribute('aria-expanded', String(!project.body.hidden));
    for (const companion of companions.values()) if (companion.row.projectId === id) syncSpriteMotion(companion);
  });
  project.grip.addEventListener('dragstart', (event: DragEvent): void => {
    if (!orderLoaded || project.disposed || !event.dataTransfer) { event.preventDefault(); return; }
    finishDrag();
    draggedProject = project;
    hideWorkspaceTooltip();
    section.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', storageKey);
  });
  project.grip.addEventListener('dragend', finishDrag);
  section.addEventListener('dragover', (event: DragEvent): void => {
    if (!draggedProject || draggedProject === project || draggedProject.disposed) return;
    event.preventDefault();
    const heading: DOMRect = section.querySelector('.project-heading')!.getBoundingClientRect();
    const after: boolean = event.clientY > heading.top + heading.height / 2;
    section.classList.toggle('drop-before', !after);
    section.classList.toggle('drop-after', after);
    const bounds: DOMRect = list.parentElement!.getBoundingClientRect();
    if (event.clientY < bounds.top + 40) list.parentElement!.scrollBy(0, -20);
    else if (event.clientY > bounds.bottom - 40) list.parentElement!.scrollBy(0, 20);
  });
  section.addEventListener('dragleave', (event: DragEvent): void => {
    if (!(event.relatedTarget instanceof Node) || !section.contains(event.relatedTarget)) section.classList.remove('drop-before', 'drop-after');
  });
  section.addEventListener('drop', (event: DragEvent): void => {
    const source: ProjectGroup | undefined = draggedProject;
    if (!source || event.dataTransfer?.getData('text/plain') !== source.storageKey) return;
    event.preventDefault();
    const heading: DOMRect = section.querySelector('.project-heading')!.getBoundingClientRect();
    moveProject(source, project, event.clientY > heading.top + heading.height / 2);
    finishDrag();
  });
  project.grip.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const direction: number = event.key === 'ArrowUp' ? -1 : 1;
    const sections: Element[] = Array.from(list.children).filter((section: Element): boolean => !(section as HTMLElement).hidden);
    const targetSection: Element | undefined = sections[sections.indexOf(section) + direction];
    const target: ProjectGroup | undefined = Array.from(projects.values()).find((item: ProjectGroup): boolean => item.section === targetSection);
    if (target) moveProject(project, target, direction > 0);
  });
  list.append(section);
  return project;
}

function animateSprite(companion: Companion): void {
  const dialogue: Record<AgentRow['state'], string> = {
    working: 'works',
    blocked: 'needs help',
    waiting: 'waits for you',
    done: 'is done and rests',
    unknown: 'status unknown'
  };
  const message: string = `${companion.species.name} ${dialogue[companion.row.state]}`;
  if (companion.dialogue.textContent !== message) companion.dialogue.textContent = message;
  companion.animation?.cancel();
  companion.animation = null;
  if (companion.disposed) return;
  const state: AgentRow['state'] = companion.row.state;
  const value: string = pickAnimation(companion.species, STATE_OF[state], companion.overrides[STATE_OF[state]]);
  // A scene sprite walks and tumbles a short way, so it stays off its neighbours.
  companion.animation = playSprite(companion.sprite, companion.species, value, resolveSpeed(companion.species), state === 'unknown', 8);
  if (companion.animation) syncSpriteMotion(companion);
}

// Draws the first frame of an animation on a sprite element and, unless motion is paused, loops it.
// Shock turns through its 8 rows and Tumble runs there and back; every other animation plays in place.
function playSprite(sprite: HTMLElement, species: Character, value: string, speed: number, still: boolean, travel: number = 35): Animation | null {
  const sheet: SpriteAnimation = sheetFor(species, value);
  const scale: number = sheet.scale ?? species.scale;
  const width: number = sheet.width * scale;
  const height: number = sheet.height * scale;
  const turning: boolean = sheet === species.animations.shock;
  const tumbling: boolean = value === 'tumbleback';
  sprite.dataset.turning = String(turning);
  sprite.dataset.tumbling = String(tumbling);
  sprite.style.width = `${width}px`;
  sprite.style.height = `${height}px`;
  sprite.style.backgroundImage = `url("${sheet.path}")`;
  sprite.style.backgroundSize = `${width * sheet.columns}px auto`;
  sprite.style.backgroundPosition = `0px ${-sheet.row * height}px`;
  sprite.style.transform = tumbling
    ? `translateY(${sheet.rotatedBottomOffsets![0] * scale}px) rotate(90deg)`
    : `translateY(${sheet.bottomOffset * scale}px)`;
  if (paused || still) return null;
  const durations: number[] = sheet.durations.slice(0, sheet.columns);
  const cycle: number = durations.reduce((sum: number, duration: number): number => sum + duration, 0);
  const segments: number = turning ? 8 : tumbling ? 2 : 1;
  const total: number = tumbling
    ? cycle + species.animations.tumbleback!.durations.reduce((sum: number, duration: number): number => sum + duration, 0)
    : cycle * segments;
  const frames: Keyframe[] = [];
  let elapsed: number = 0;
  for (let segment: number = 0; segment < segments; segment++) {
    const segmentSheet: SpriteAnimation = tumbling && segment === 1 ? species.animations.tumbleback! : sheet;
    const segmentScale: number = segmentSheet.scale ?? species.scale;
    const segmentWidth: number = segmentSheet.width * segmentScale;
    const segmentHeight: number = segmentSheet.height * segmentScale;
    const segmentDurations: number[] = segmentSheet.durations;
    const row: number = turning ? segment : sheet.row;
    for (let index: number = 0; index < segmentDurations.length; index++) {
      const frame: Keyframe = { backgroundPosition: `${-index * segmentWidth}px ${-row * segmentHeight}px`, offset: elapsed / total, easing: 'steps(1, end)' };
      if (tumbling) {
        const progress: number = index / (segmentDurations.length - 1);
        frame.backgroundImage = `url("${segmentSheet.path}")`;
        frame.backgroundSize = `${segmentWidth * segmentSheet.columns}px auto`;
        frame.width = `${segmentWidth}px`;
        frame.height = `${segmentHeight}px`;
        frame.transform = `translate(${(segment === 0 ? 1 : -1) * travel * (2 * progress - 1)}px, ${segmentSheet.rotatedBottomOffsets![segment] * segmentScale}px) rotate(${segment === 0 ? 90 : -90}deg)`;
      }
      frames.push(frame);
      elapsed += segmentDurations[index];
    }
  }
  if (frames.length <= 1) return null;
  frames.push({ ...frames[frames.length - 1], offset: 1 });
  return sprite.animate(frames, { duration: total * (turning || tumbling ? 4 : 1) / (tumbling ? 1 : speed), iterations: Infinity });
}

function syncSpriteMotion(companion: Companion): void {
  const animation: Animation | null = companion.animation;
  if (!animation) return;
  const hidden: boolean = paused || document.hidden || !companion.inView || companion.card.closest('[hidden]') !== null;
  if (hidden && animation.playState === 'running') animation.pause();
  else if (!hidden && animation.playState === 'paused') animation.play();
}

function updateMotion(): void {
  document.body.classList.toggle('paused', paused);
  motionButton.setAttribute('aria-label', paused ? 'Resume motion' : 'Pause motion');
  motionButton.removeAttribute('title');
  motionButton.setAttribute('aria-pressed', String(paused));
  for (const companion of companions.values()) {
    if (paused || reducedMotion.matches) {
      companion.focus.classList.remove('selection-hop');
      companion.cry.classList.remove('state-pop');
    }
    animateSprite(companion);
  }
  if (speciesOwner && !battleAnimations.hidden) renderAnimations();
  audioVisualizer?.setMotionPaused(paused);
}

// A saved choice wins, then the default of the agent's kind, then a stable pick from the agent id.
function startingSpecies(row: AgentRow): Character {
  return findCharacter(agentDefaultId(row.agent)) ?? POKEMON[defaultPokemon(row.id, POKEMON.length)];
}

async function loadChoice(companion: Companion): Promise<void> {
  const revision: number = ++companion.choiceRevision;
  try {
    if (!companion.storageKey) companion.storageKey = await choiceKey(companion.row.id);
    if (companion.disposed) return;
    const [result, ...own]: { value: unknown }[] = await Promise.all([
      orca.host.call('storage.get', { key: companion.storageKey }),
      ...STATES.map((state: State): Promise<{ value: unknown }> => (orca.host.call('storage.get', { key: `${companion.storageKey}.${state}` }) as Promise<{ value: unknown }>).catch((error: unknown): { value: unknown } => {
        if (!companion.disposed && revision === companion.choiceRevision && !companion.saving) showError(error);
        return { value: companion.overrides[state] };
      }))
    ]) as { value: unknown }[];
    if (companion.disposed || revision !== companion.choiceRevision || companion.saving) return;
    const species: Character | undefined = findCharacter(result.value);
    companion.species = species ?? startingSpecies(companion.row);
    companion.overrides = {};
    STATES.forEach((state: State, index: number): void => {
      const saved: unknown = own[index].value;
      if (typeof saved === 'string' && saved !== '') companion.overrides[state] = saved;
    });
    companion.select.title = `Change Pokémon: ${companion.species.name}`;
    if (speciesOwner === companion) {
      renderSpecies();
      if (!battleAnimations.hidden) renderAnimations();
    }
    animateSprite(companion);
  } catch (error: unknown) { if (!companion.disposed && revision === companion.choiceRevision && !companion.saving) showError(error); }
  finally {
    if (!companion.disposed && revision === companion.choiceRevision && !companion.saving) {
      companion.select.disabled = false;
    }
  }
}

function createCompanion(row: AgentRow, storageKey: string): Companion {
  const card: HTMLElement = document.createElement('article');
  card.className = 'agent-card';
  card.dataset.orderKey = storageKey;
  // This is constant markup. Agent names and all host data use textContent below.
  card.innerHTML = '<span class="state"><span class="state-label"></span></span><h2><button type="button" class="open"></button></h2><button class="drag-grip" type="button" disabled title="Drag to rearrange, or use Arrow Up and Arrow Down">' + GRIP_ICON + '</button><button type="button" class="agent-icon" data-agent="unknown"></button><button type="button" class="species-control species-picker" aria-haspopup="dialog" aria-expanded="false" aria-controls="species-panel" title="Change Pokémon"><span class="pokeball" aria-hidden="true"></span></button>';
  // The sprite is the pointer's way to the agent; the name in the list is the keyboard's.
  const perch: HTMLElement = document.createElement('div');
  perch.className = 'perch';
  perch.dataset.orderKey = storageKey;
  perch.innerHTML = '<span class="cry" aria-hidden="true">help</span><button type="button" class="habitat" tabindex="-1"><span class="actor" aria-hidden="true"><span class="sprite"></span></span></button>';
  const select: HTMLButtonElement = card.querySelector('.species-picker')!;
  const species: Character = startingSpecies(row);
  const dialogue: HTMLParagraphElement = document.createElement('p');
  dialogue.className = 'companion-dialogue';
  dialogue.setAttribute('role', 'status');
  dialogue.setAttribute('aria-live', 'polite');
  dialogue.setAttribute('aria-atomic', 'true');
  perch.append(dialogue);
  select.disabled = true;
  const companion: Companion = {
    row, card, perch, select, species, overrides: {}, inView: true,
    title: card.querySelector('h2')!,
    open: card.querySelector('.open')!,
    cry: perch.querySelector('.cry')!,
    agentBadge: card.querySelector('.agent-icon')!,
    status: card.querySelector('.state-label')!,
    dialogue,
    focus: perch.querySelector('.habitat')!,
    grip: card.querySelector('.drag-grip')!,
    sprite: perch.querySelector('.sprite')!,
    animation: null, saving: false, choiceRevision: 0, storageKey, disposed: false
  };
  companion.agentBadge.addEventListener('mouseenter', (): void => {
    if (document.activeElement === companion.agentBadge) { showWorkspaceTooltip(companion); return; }
    hideWorkspaceTooltip();
    tooltipDelay = setTimeout((): void => { showWorkspaceTooltip(companion); }, 600);
  });
  companion.agentBadge.addEventListener('focus', (): void => { showWorkspaceTooltip(companion); });
  companion.agentBadge.addEventListener('click', (): void => { showWorkspaceTooltip(companion); });
  companion.agentBadge.addEventListener('mouseleave', (): void => { if (document.activeElement !== companion.agentBadge) hideWorkspaceTooltip(); });
  companion.agentBadge.addEventListener('blur', hideWorkspaceTooltip);
  companion.grip.addEventListener('dragstart', (event: DragEvent): void => {
    if (!orderLoaded || sortMode !== 'manual' || companion.disposed || !event.dataTransfer) { event.preventDefault(); return; }
    finishDrag();
    dragged = companion;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', companion.storageKey);
    companion.card.classList.add('dragging');
  });
  companion.grip.addEventListener('dragend', (): void => {
    finishDrag();
  });
  card.addEventListener('dragover', (event: DragEvent): void => {
    if (!dragged || dragged === companion || dragged.disposed || sortMode !== 'manual' || dragged.row.projectId !== companion.row.projectId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const after: boolean = event.clientY > card.getBoundingClientRect().top + card.offsetHeight / 2;
    card.classList.toggle('drop-before', !after);
    card.classList.toggle('drop-after', after);
    const scroller: HTMLElement = list.parentElement!;
    const bounds: DOMRect = scroller.getBoundingClientRect();
    if (event.clientY < bounds.top + 40) scroller.scrollBy(0, -20);
    else if (event.clientY > bounds.bottom - 40) scroller.scrollBy(0, 20);
  });
  card.addEventListener('dragleave', (event: DragEvent): void => {
    if (!(event.relatedTarget instanceof Node) || !card.contains(event.relatedTarget)) card.classList.remove('drop-before', 'drop-after');
  });
  card.addEventListener('drop', (event: DragEvent): void => {
    card.classList.remove('drop-before', 'drop-after');
    const source: Companion | undefined = dragged;
    if (!source || event.dataTransfer?.getData('text/plain') !== source.storageKey) return;
    event.preventDefault();
    moveCompanion(source, companion, event.clientY > card.getBoundingClientRect().top + card.offsetHeight / 2);
    finishDrag();
  });
  companion.grip.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const direction: number = event.key === 'ArrowUp' ? -1 : 1;
    const cards: Element[] = Array.from(card.parentElement!.children).filter((item: Element): boolean => !(item as HTMLElement).hidden);
    const targetCard: Element | undefined = cards[cards.indexOf(card) + direction];
    const target: Companion | undefined = Array.from(companions.values()).find((item: Companion): boolean => item.card === targetCard);
    if (target) moveCompanion(companion, target, direction > 0);
  });
  companion.focus.addEventListener('click', async (): Promise<void> => {
    companion.focus.disabled = true;
    try { await focusAgent(companion); }
    finally { companion.focus.disabled = false; }
  });
  companion.open.addEventListener('click', (): void => { void focusAgent(companion); });
  for (const part of [card, perch]) {
    part.addEventListener('contextmenu', (event: MouseEvent): void => {
      event.preventDefault();
      openSpecies(companion);
      if (speciesOwner === companion) showBattlePage('species');
    });
    // The pointer, or a focus ring someone can see, points an agent out. Leaving puts away only its own line.
    part.addEventListener('pointerenter', (): void => { spotlight(companion); });
    part.addEventListener('focusin', (event: Event): void => {
      if (event.target instanceof Element && event.target.matches(':focus-visible')) spotlight(companion);
    });
    for (const type of ['pointerleave', 'focusout'] as const) {
      part.addEventListener(type, (): void => { if (card.classList.contains('lit')) spotlight(undefined); });
    }
  }
  select.addEventListener('click', (): void => { openSpecies(companion); });
  projects.get(row.projectId)!.list.append(card);
  cardCompanions.set(card, companion);
  cardCompanions.set(perch, companion);
  viewObserver?.observe(perch);
  void loadChoice(companion);
  return companion;
}

function agentBrand(agent: string): string {
  const name: string = agent.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  if (name.includes('claude')) return 'claude';
  if (name.includes('codex') || name.includes('openai')) return 'codex';
  if (name.includes('opencode')) return 'opencode';
  if (name.includes('gemini')) return 'gemini';
  if (name.includes('copilot')) return 'copilot';
  if (name.includes('cursor')) return 'cursor';
  if (name.includes('kilo')) return 'kilocode';
  if (name.includes('roo code') || name.includes('roocode')) return 'roocode';
  if (name.includes('windsurf')) return 'windsurf';
  if (name.includes('cline')) return 'cline';
  if (name.split(' ').includes('amp')) return 'amp';
  if (name.includes('devin')) return 'devin';
  if (name.includes('trae')) return 'trae';
  if (name.includes('zencoder')) return 'zencoder';
  if (name.includes('lovable')) return 'lovable';
  return 'unknown';
}

function paintCompanion(companion: Companion, row: AgentRow): void {
  const changed: boolean = companion.row.state !== row.state;
  const asks: boolean = needsYou(row.state) && !needsYou(companion.row.state);
  companion.row = row;
  companion.card.dataset.state = companion.perch.dataset.state = row.state;
  companion.open.textContent = row.title;
  companion.open.title = row.title;
  companion.agentBadge.dataset.agent = agentBrand(row.agent);
  companion.agentBadge.setAttribute('aria-label', `${row.agent} agent details`);
  if (tooltipOwner === companion) showWorkspaceTooltip(companion);
  companion.status.textContent = labels[row.state];
  companion.status.parentElement!.title = labels[row.state];
  companion.grip.setAttribute('aria-label', `Rearrange ${row.title}`);
  companion.focus.setAttribute('aria-label', `Focus ${row.title} in ${row.workspace}`);
  companion.focus.title = `Focus ${row.title}`;
  companion.select.setAttribute('aria-label', `Pokémon for ${row.title} in ${row.workspace}`);
  if (!needsYou(row.state)) companion.cry.classList.remove('state-pop');
  if (asks && !paused && !reducedMotion.matches) {
    companion.cry.classList.add('state-pop');
    companion.cry.addEventListener('animationend', (): void => {
      companion.cry.classList.remove('state-pop');
    }, { once: true });
  }
  if (changed || !companion.sprite.style.backgroundImage) animateSprite(companion);
}

// A folded repo still shows each agent's state and how many need you.
function paintFolded(project: ProjectGroup): void {
  const states: string[] = Array.from(project.list.children, (card: Element): string => (card as HTMLElement).dataset.state!);
  const asking: number = states.filter(needsYou).length;
  const dots: HTMLElement[] = states.map((state: string): HTMLElement => {
    const dot: HTMLElement = document.createElement('span');
    dot.className = 'state';
    dot.dataset.state = state;
    return dot;
  });
  if (asking) {
    const badge: HTMLElement = document.createElement('b');
    badge.textContent = String(asking);
    dots.unshift(badge);
  }
  project.dots.replaceChildren(...dots);
}

function updateVisibility(): void {
  const focused: Element | null = document.activeElement;
  let focusHidden: boolean = false;
  let visible: number = 0;
  for (const companion of companions.values()) {
    companion.card.hidden = companion.perch.hidden = statusFilter === 'blocked' ? !needsYou(companion.row.state)
      : statusFilter !== 'all' && companion.row.state !== statusFilter;
    if (!companion.card.hidden) { visible++; continue; }
    if (companion.card.contains(focused) || companion.perch.contains(focused) || (speciesOwner === companion && speciesPanel.contains(focused))) focusHidden = true;
    if (speciesOwner === companion) closeSpecies();
    if (tooltipOwner === companion) hideWorkspaceTooltip();
  }
  for (const project of projects.values()) {
    const shown: number = Array.from(project.list.children).filter((card: Element): boolean => !(card as HTMLElement).hidden).length;
    project.section.hidden = shown === 0;
    if (project.section.hidden && project.section.contains(focused)) focusHidden = true;
    project.count.textContent = statusFilter === 'all' ? String(project.list.children.length) : `${shown}/${project.list.children.length}`;
    project.count.classList.toggle('visually-hidden', statusFilter === 'all');
    layoutField(project);
    paintFolded(project);
    project.toggle.setAttribute('aria-label', `${project.name}, ${shown}${statusFilter === 'all' ? '' : ` of ${project.list.children.length}`} agent${shown === 1 ? '' : 's'}`);
  }
  for (const companion of companions.values()) syncSpriteMotion(companion);
  if (dragged?.card.hidden || draggedProject?.section.hidden) finishDrag();
  if (focusHidden) viewButton.focus();
  element('filter-empty').hidden = companions.size === 0 || visible !== 0;
  clearFilter.hidden = statusFilter === 'all';
  const filterLabel: string = filterSelect.selectedOptions[0].textContent!;
  if (activeFilterLabel.textContent !== filterLabel) activeFilterLabel.textContent = filterLabel;
  clearFilter.title = clearFilter.ariaLabel = `Clear status filter: ${filterLabel}`;
  viewButton.dataset.active = String(statusFilter !== 'all' || sortMode !== 'manual');
  viewButton.title = `Filter and sort agents: ${filterSelect.selectedOptions[0].textContent}, ${sortSelect.selectedOptions[0].textContent}`;
  const asking: number = [...companions.values()].filter((companion: Companion): boolean => needsYou(companion.row.state)).length;
  const count: string = statusFilter === 'all' ? String(companions.size) : `${visible}/${companions.size}`;
  needsYouButton.hidden = asking === 0;
  needsYouButton.textContent = String(asking);
  needsYouButton.title = needsYouButton.ariaLabel = `${asking} agent${asking === 1 ? ' needs' : 's need'} you. Go to the next one`;
  // The red number says who needs you; this line only shows for a filter or a stale roster.
  summary.parentElement!.classList.toggle('visually-hidden', statusFilter === 'all' && !rosterStale);
  const message: string = `${count} companion${companions.size === 1 ? '' : 's'}${rosterStale ? ' · stale' : statusFilter !== 'all' ? '' : asking ? ` · ${asking} need${asking === 1 ? 's' : ''} help` : ''}`;
  if (summary.textContent !== message) summary.textContent = message;
}

function setStatusFilter(value: string): void {
  statusFilter = value === 'working' || value === 'blocked' || value === 'done' ? value : 'all';
  filterSelect.value = statusFilter;
  finishDrag();
  updateVisibility();
}

async function refresh(): Promise<void> {
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true;
  refreshButton.disabled = true;
  const queryRevision: number = statusRevision;
  const force: boolean = forceRoster;
  forceRoster = false;
  try {
    const roster: Roster = await orca.plugin.request('roster', { force }) as Roster;
    const signature: string = JSON.stringify(roster);
    if (signature === lastRosterSignature && !sortRequested && !rosterStale && statusUpdates.size === 0) return;
    const keys: string[] = await Promise.all(roster.agents.map((row: AgentRow): Promise<string> => {
      const existing: Companion | undefined = companions.get(row.id);
      return existing ? Promise.resolve(existing.storageKey) : choiceKey(row.id);
    }));
    const projectNames: Map<string, string> = new Map(roster.agents.map((row: AgentRow): [string, string] => [row.projectId, row.projectName]));
    const projectIds: string[] = Array.from(projectNames.keys());
    const projectKeys: string[] = await Promise.all(projectIds.map((id: string): Promise<string> => {
      const existing: ProjectGroup | undefined = projects.get(id);
      return existing ? Promise.resolve(existing.storageKey) : choiceKey(`project:${id}`);
    }));
    for (let index: number = 0; index < projectIds.length; index++) {
      const id: string = projectIds[index];
      const name: string = projectNames.get(id)!;
      const existing: ProjectGroup | undefined = projects.get(id);
      if (existing) existing.name = name;
      else projects.set(id, createProject(id, name, projectKeys[index]));
    }
    const focusedBeforeRefresh: HTMLElement | null = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const ids: Set<string> = new Set<string>(roster.agents.map((row: AgentRow): string => row.id));
    for (const [id, companion] of companions) {
      if (ids.has(id)) continue;
      companion.disposed = true;
      if (speciesOwner === companion) closeSpecies();
      if (tooltipOwner === companion) hideWorkspaceTooltip();
      if (dragged === companion) finishDrag();
      companion.choiceRevision++;
      companion.animation?.cancel();
      viewObserver?.unobserve(companion.perch);
      companion.card.remove();
      companion.perch.remove();
      companions.delete(id);
    }
    for (let index: number = 0; index < roster.agents.length; index++) {
      const row: AgentRow = roster.agents[index];
      let companion: Companion | undefined = companions.get(row.id);
      if (!companion) { companion = createCompanion(row, keys[index]); companions.set(row.id, companion); }
      const group: ProjectGroup = projects.get(row.projectId)!;
      if (companion.card.parentElement !== group.list) {
        if (speciesOwner === companion) closeSpecies();
        if (dragged === companion) finishDrag();
        if (tooltipOwner === companion) hideWorkspaceTooltip();
        group.list.append(companion.card);
      }
      const update: { revision: number; state: AgentRow['state'] } | undefined = statusUpdates.get(JSON.stringify([row.workspaceId, row.paneKey]));
      paintCompanion(companion, update && update.revision > queryRevision ? { ...row, state: update.state } : row);
    }
    for (const [id, project] of projects) {
      if (projectNames.has(id)) continue;
      project.disposed = true;
      if (draggedProject === project) finishDrag();
      fieldObserver?.unobserve(project.field);
      project.section.remove();
      projects.delete(id);
    }
    for (const project of projects.values()) layoutField(project);
    for (const [key, update] of statusUpdates) if (update.revision <= queryRevision) statusUpdates.delete(key);
    element('empty').hidden = companions.size !== 0;
    element('partial').hidden = !roster.partial;
    element('partial').title = roster.partialReason ?? '';
    rosterStale = false;
    rosterError = '';
    paintError();
    arrangeCards(sortRequested);
    if (focusedBeforeRefresh?.isConnected && document.activeElement !== focusedBeforeRefresh) {
      const group: ProjectGroup | undefined = Array.from(projects.values()).find((project: ProjectGroup): boolean => project.section.contains(focusedBeforeRefresh));
      const restore: HTMLElement | null = focusedBeforeRefresh.closest('.agent-card[hidden], .project-group[hidden]') ? viewButton : group?.body.hidden ? group.toggle : focusedBeforeRefresh instanceof HTMLButtonElement && focusedBeforeRefresh.disabled ? focusedBeforeRefresh.closest('.agent-card')?.querySelector('.species-picker') ?? null : focusedBeforeRefresh;
      restore?.focus({ preventScroll: restore !== viewButton });
    }
    sortRequested = false;
    lastRosterSignature = signature;
  } catch (error: unknown) {
    lastRosterSignature = '';
    rosterStale = true;
    rosterError = error instanceof Error ? error.message : String(error);
    paintError();
    if (companions.size) updateVisibility();
    else if (summary.textContent !== 'Roster unavailable') summary.textContent = 'Roster unavailable';
  } finally {
    refreshing = false;
    refreshButton.disabled = false;
    if (refreshAgain) { refreshAgain = false; scheduleRefresh(); }
  }
}

function scheduleRefresh(): void {
  if (refreshTimer !== undefined) return;
  refreshTimer = setTimeout((): void => { refreshTimer = undefined; void refresh(); }, 200);
}

function statusChanged(payload: unknown): void {
  if (payload === null || typeof payload !== 'object') return;
  const event: { paneKey?: unknown; workspaceId?: unknown; state?: unknown } = payload as { paneKey?: unknown; workspaceId?: unknown; state?: unknown };
  if (typeof event.paneKey !== 'string') return;
  const workspaceId: string | undefined = typeof event.workspaceId === 'string' ? event.workspaceId : undefined;
  const matches: Companion[] = Array.from(companions.values()).filter((companion: Companion): boolean =>
    companion.row.paneKey === event.paneKey && (workspaceId === undefined || companion.row.workspaceId === workspaceId));
  if (workspaceId === undefined && matches.length !== 1) { scheduleRefresh(); return; }
  const key: string = JSON.stringify([workspaceId ?? matches[0].row.workspaceId, event.paneKey]);
  const state: AgentRow['state'] = agentState(event.state);
  statusUpdates.set(key, { revision: ++statusRevision, state });
  for (const companion of matches) {
    paintCompanion(companion, { ...companion.row, state });
  }
  updateVisibility();
  scheduleRefresh();
}

async function start(): Promise<void> {
  viewPanel.addEventListener('toggle', (): void => {
    const open: boolean = viewPanel.matches(':popover-open');
    viewButton.setAttribute('aria-expanded', String(open));
    if (!open) return;
    closeSpecies();
    hideWorkspaceTooltip();
    const anchor: DOMRect = viewButton.getBoundingClientRect();
    viewPanel.style.left = `${Math.max(8, Math.min(anchor.right - viewPanel.offsetWidth, innerWidth - viewPanel.offsetWidth - 8))}px`;
    viewPanel.style.top = `${Math.max(8, Math.min(anchor.bottom + 6, innerHeight - viewPanel.offsetHeight - 8))}px`;
    filterSelect.focus({ preventScroll: true });
  });
  const usageButton: HTMLButtonElement = element('usage-help');
  const usageTooltip: HTMLElement = element('usage-tooltip');
  // Both menus hang under the ⋯ button, at any text size, with 12 px free at the bottom.
  function belowMore(popover: HTMLElement): void {
    const box: DOMRect = moreButton.getBoundingClientRect();
    popover.style.top = `${box.bottom + 6}px`;
    popover.style.maxHeight = `${Math.max(0, innerHeight - box.bottom - 18)}px`;
  }
  moreMenu.addEventListener('beforetoggle', (): void => { belowMore(moreMenu); });
  moreMenu.addEventListener('toggle', (): void => {
    if (!moreMenu.matches(':popover-open')) return;
    closeSpecies();
    hideWorkspaceTooltip();
  });
  usageButton.addEventListener('click', (): void => {
    moreMenu.hidePopover();
    belowMore(usageTooltip);
    moreButton.focus();
    usageTooltip.showPopover();
    usageTooltip.focus({ preventScroll: true });
  });
  needsYouButton.addEventListener('click', focusNextAsking);
  list.parentElement!.addEventListener('scroll', (): void => { closeSpecies(speciesPanel.contains(document.activeElement)); });
  new ResizeObserver((): void => { closeSpecies(speciesPanel.contains(document.activeElement)); }).observe(list.parentElement!);
  list.addEventListener('dragstart', (): void => { closeSpecies(); });
  list.addEventListener('click', (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest('.project-toggle')) closeSpecies();
  });
  window.addEventListener('resize', (): void => { closeSpecies(speciesPanel.contains(document.activeElement)); viewPanel.hidePopover(); });
  document.addEventListener('visibilitychange', (): void => { closeSpecies(); viewPanel.hidePopover(); });
  list.parentElement!.addEventListener('scroll', hideWorkspaceTooltip);
  new ResizeObserver(hideWorkspaceTooltip).observe(list.parentElement!);
  list.addEventListener('pointerdown', hideWorkspaceTooltip);
  list.addEventListener('dragstart', hideWorkspaceTooltip);
  window.addEventListener('resize', hideWorkspaceTooltip);
  document.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.isComposing || event.key !== 'Escape') return;
    if (event.target instanceof Element && event.target.closest('dialog:modal')) return;
    hideWorkspaceTooltip();
    if (speciesOwner) { event.preventDefault(); closeSpecies(true); }
  });
  if (typeof ResizeObserver !== 'undefined') {
    const scroller: HTMLElement = list.parentElement!;
    new ResizeObserver((): void => {
      document.documentElement.style.setProperty('--scrollbar-width', `${scroller.offsetWidth - scroller.clientWidth}px`);
    }).observe(scroller);
  }
  updateMotion();
  paintSky();
  setInterval(paintSky, 60_000);
  document.addEventListener('visibilitychange', paintSky);
  refreshButton.addEventListener('click', async (): Promise<void> => {
    moreMenu.hidePopover();
    sortRequested = true;
    forceRoster = true;
    audioVisualizer?.refresh();
    if (!cardOrderWritable || !projectOrderWritable) {
      refreshButton.disabled = true;
      await loadManualOrder();
    }
    await refresh();
  });
  sortSelect.addEventListener('change', (): void => {
    sortMode = sortSelect.value === 'attention' || sortSelect.value === 'name' ? sortSelect.value : 'manual';
    finishDrag();
    arrangeCards(true);
  });
  filterSelect.addEventListener('change', (): void => {
    setStatusFilter(filterSelect.value);
  });
  clearFilter.addEventListener('click', (): void => {
    setStatusFilter('all');
    viewButton.focus();
  });
  motionButton.addEventListener('click', (): void => { paused = !paused; updateMotion(); });
  reducedMotion.addEventListener('change', (): void => { paused = reducedMotion.matches; updateMotion(); });
  if (typeof orca === 'undefined') { showError('Open this panel inside Orca after approving its permissions.'); return; }
  for (const method of ['agents.list', 'events.subscribe', 'plugin.request', 'storage.get', 'storage.set']) {
    if (!orca.host.has(method)) { showError(`This Orca does not support ${method}. Update Orca to 1.4.250 or newer.`); return; }
  }
  audioVisualizer = setupAudioVisualizer(orca.plugin, paused, orca.host);
  updateAudioTheme();
  orca.on('theme', updateAudioTheme);
  orca.on('agent.status.changed', statusChanged);
  orca.on('workspace.changed', scheduleRefresh);
  orca.on('workspace.created', scheduleRefresh);
  orca.on('workspace.removed', scheduleRefresh);
  orca.storage.onDidChange((event: { key: string }): void => {
    if (event.key === orderKey || event.key === projectOrderKey) {
      if (orderSaving || dragged || draggedProject || orderDirty.size) orderReloadPending = true;
      else void loadManualOrder();
    }
    audioVisualizer?.preferenceChanged(event.key);
    if (event.key === SETTINGS_KEY) void loadSettings().catch(showError);
    if (event.key === AGENT_DEFAULTS_KEY) void loadAgentDefaults().then(reloadChoices).catch(showError);
    for (const companion of companions.values()) {
      if ((companion.storageKey === event.key || STATES.some((state: State): boolean => `${companion.storageKey}.${state}` === event.key)) && !companion.saving) void loadChoice(companion);
    }
  });
  document.addEventListener('visibilitychange', (): void => {
    hideWorkspaceTooltip();
    for (const companion of companions.values()) syncSpriteMotion(companion);
    if (!document.hidden) scheduleRefresh();
  });
  window.addEventListener('focus', scheduleRefresh);
  window.addEventListener('pageshow', scheduleRefresh);
  await loadUserCharacters().catch((error: unknown): void => {
    notifySprites(`Imported sprites could not be loaded: ${error instanceof Error ? error.message : String(error)}`, true);
  });
  await loadSettings().catch(showError);
  await loadAgentDefaults().catch(showError);
  // A refresh from pageshow or focus may have made cards before the imported sprites were loaded.
  reloadChoices();
  await loadManualOrder();
  await refresh();
}

void start().catch(showError);
