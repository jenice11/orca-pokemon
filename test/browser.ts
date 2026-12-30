import type { AgentRow, Roster } from '../model.ts';
import { POKEMON, type Pokemon, type SpriteAnimation } from '../panel/sprites.ts';

interface Fixture {
  agents: AgentRow[];
  failStorage: boolean;
  failRoster: boolean;
  notifyStorage(key: string): void;
  calls: { name?: string; method?: string; input?: { id: string }; params?: { key: string } }[];
  emit(event: string, payload: unknown): void;
}

declare const fixture: Fixture;
declare const orca: {
  plugin: { request(name: string, input?: unknown): Promise<unknown> };
  host: { call(method: string, params: unknown): Promise<unknown> };
};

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
function select(): HTMLButtonElement { return document.querySelector('.species-picker')!; }
function searchSpecies(query: string): void {
  if (!document.getElementById('battle-menu')!.hidden) button('battle-pokemon').click();
  const search: HTMLInputElement = document.querySelector('#species-search')!;
  search.value = query;
  search.dispatchEvent(new Event('input'));
}
function chooseSpecies(query: string): void {
  select().click();
  searchSpecies(query);
  (document.querySelector('#species-results button') as HTMLButtonElement).click();
}
function firstCard(): HTMLElement { return document.querySelector('.agent-card')!; }
function perch(card: Element = firstCard()): HTMLElement { return document.querySelector(`.perch[data-order-key="${(card as HTMLElement).dataset.orderKey}"]`)!; }
// Brightness 0 to 1 of a computed colour, which comes back as rgb() or as color(srgb …) when it was mixed.
function brightness(color: string): number {
  const mixed: RegExpMatchArray | null = color.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/);
  const [red, green, blue]: number[] = (mixed ?? color.match(/rgba?\((\d+), (\d+), (\d+)/)!).slice(1, 4).map(Number);
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / (mixed ? 1 : 255);
}
async function refresh(): Promise<void> {
  await until((): boolean => !button('refresh').disabled);
  button('refresh').click();
  await until((): boolean => !button('refresh').disabled);
}

export async function runChoiceReadRaces(): Promise<string> {
  await until((): boolean => document.querySelectorAll('.species-picker:enabled').length === 4);
  const key: string = firstCard().dataset.orderKey!;
  const call: typeof orca.host.call = orca.host.call;
  for (let index: number = 0; index < 2; index++) {
    const delayedKey: string = index === 0 ? key : `${key}.work`;
    const species: Pokemon = POKEMON.find((pokemon: Pokemon): boolean => pokemon.id === (index === 0 ? 25 : 133))!;
    let rejectOld: ((reason: Error) => void) | undefined;
    orca.host.call = async (method: string, params: unknown): Promise<unknown> => {
      if (method === 'storage.get' && (params as { key: string }).key === delayedKey && !rejectOld) {
        return new Promise<unknown>((_, reject): void => { rejectOld = reject; });
      }
      return call(method, params);
    };
    try {
      fixture.notifyStorage(key);
      await until((): boolean => rejectOld !== undefined);
      await call('storage.set', { key, value: species.id });
      await until((): boolean => select().title.includes(species.name));
      rejectOld!(new Error('Obsolete choice read failed'));
      await new Promise<number>(requestAnimationFrame);
      check(document.getElementById('error')!.hidden, 'Obsolete species and work reads must not report errors after a newer successful read.');
    } finally { orca.host.call = call; }
  }
  orca.host.call = async (method: string, params: unknown): Promise<unknown> => {
    if (method === 'storage.get' && (params as { key: string }).key === `${key}.work`) throw new Error('Current work read failed');
    return call(method, params);
  };
  try {
    fixture.notifyStorage(`${key}.work`);
    await until((): boolean => !document.getElementById('error')!.hidden);
    check(document.getElementById('error')!.textContent!.includes('Current work read failed'), 'Current read failures must remain visible.');
  } finally { orca.host.call = call; }
  return 'obsolete choice-read errors stay hidden while current failures remain visible';
}

export async function run(): Promise<string[]> {
  const passed: string[] = [];
  const reduceMotion: boolean = matchMedia('(prefers-reduced-motion: reduce)').matches;
  await until((): boolean => document.querySelectorAll('.agent-card').length === 4 && !select().disabled);
  await orca.host.call('storage.set', { key: 'cards.order.v1', value: [] });
  await until((): boolean => firstCard().querySelector('h2')!.textContent === fixture.agents[0].title);
  for (const event of ['focus', 'pageshow']) {
    const rosterCalls: number = fixture.calls.filter((call): boolean => call.name === 'roster').length;
    window.dispatchEvent(new Event(event));
    await until((): boolean => fixture.calls.filter((call): boolean => call.name === 'roster').length > rosterCalls);
  }
  const rosterRequests = (): number => fixture.calls.filter((call): boolean => call.name === 'roster').length;
  const refreshIdle = (): boolean => !(document.getElementById('refresh') as HTMLButtonElement).disabled;
  let repaints: number = 0;
  const repaintWatcher: MutationObserver = new MutationObserver((records: MutationRecord[]): void => { repaints += records.length; });
  // paintCompanion rewrites data-state on every repaint, even when the value is unchanged.
  repaintWatcher.observe(firstCard(), { attributes: true, attributeFilter: ['data-state'] });
  const requestsBeforeSame: number = rosterRequests();
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => rosterRequests() > requestsBeforeSame);
  await until(refreshIdle);
  await new Promise<void>((resolve): void => { setTimeout(resolve, 0); });
  check(repaints === 0, 'A refresh that returns an unchanged roster must not repaint cards.');
  const originalState: AgentRow['state'] = fixture.agents[0].state;
  fixture.agents[0].state = originalState === 'working' ? 'done' : 'working';
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => repaints > 0);
  fixture.agents[0].state = originalState;
  window.dispatchEvent(new Event('focus'));
  await until((): boolean => firstCard().dataset.state === originalState);
  await until(refreshIdle);
  repaintWatcher.disconnect();
  const liveDialogue: HTMLElement = perch().querySelector('.companion-dialogue')!;
  check(liveDialogue.getAttribute('role') === 'status' && liveDialogue.getAttribute('aria-live') === 'polite' &&
    liveDialogue.getAttribute('aria-atomic') === 'true', 'Dialogue changes must expose a polite, complete status announcement.');
  let repeatedAnnouncements: number = 0;
  const announcements: MutationObserver = new MutationObserver((records: MutationRecord[]): void => { repeatedAnnouncements += records.length; });
  announcements.observe(liveDialogue, { childList: true, characterData: true, subtree: true });
  announcements.observe(document.getElementById('summary')!, { childList: true, characterData: true, subtree: true });
  await refresh();
  await Promise.resolve();
  announcements.disconnect();
  check(repeatedAnnouncements === 0, 'Refreshing unchanged agents must not repeat dialogue or summary announcements.');
  if (reduceMotion) {
    check(document.body.classList.contains('paused') && document.getAnimations().every((animation: Animation): boolean => animation.playState !== 'running'), 'Reduced motion must start with sprite and status animations stopped.');
  } else check(document.getAnimations().length >= 4, 'Sprite and status animations must run.');
  check(document.documentElement.scrollWidth <= innerWidth, 'Panel must not overflow horizontally.');
  check(document.querySelector('.card-bottom') === null, 'Species controls must not reserve a bottom row on every card.');
  const scene: HTMLElement = firstCard().closest('.project-group')!.querySelector('.field')!;
  const lanes: HTMLElement[] = Array.from(scene.querySelectorAll<HTMLElement>('.lane'));
  check(document.querySelectorAll('#agents .field').length === 1 && scene.querySelectorAll('.perch').length === 4 && lanes.every((lane: HTMLElement): boolean => lane.offsetHeight === 84),
    'A repo must have one scene that holds all its sprites in 84px lanes.');
  check(Array.from(scene.querySelectorAll<HTMLElement>('.perch'), (sprite: HTMLElement): string => sprite.dataset.orderKey!).join() ===
    Array.from(document.querySelectorAll<HTMLElement>('.agent-card'), (card: HTMLElement): string => card.dataset.orderKey!).join(), 'Sprites must stand in the order of the name list.');
  // The runner leaves keyboard focus on the first ball, which rightly points that agent out.
  check(perch().classList.contains('lit'), 'Keyboard focus in a row must point its agent out.');
  (document.activeElement as HTMLElement).blur();
  const dialogueStyle: CSSStyleDeclaration = getComputedStyle(liveDialogue);
  check(dialogueStyle.fontSize === '11px' && dialogueStyle.pointerEvents === 'none' && dialogueStyle.opacity === '0', 'A full line must stay out of sight until its agent is pointed at.');
  firstCard().dispatchEvent(new PointerEvent('pointerenter'));
  const bubble: DOMRect = liveDialogue.getBoundingClientRect();
  const field: DOMRect = scene.getBoundingClientRect();
  check(getComputedStyle(liveDialogue).opacity === '1' && scene.classList.contains('spotlit') && bubble.top >= field.top && bubble.left >= field.left - 1 && bubble.right <= field.right + 1,
    'Pointing at a name must show its line inside the scene.');
  check(getComputedStyle(perch(document.querySelectorAll('.agent-card')[2])).opacity === '0.4', 'The other sprites must step back.');
  firstCard().dispatchEvent(new PointerEvent('pointerleave'));
  check(!scene.classList.contains('spotlit') && getComputedStyle(liveDialogue).opacity === '0', 'Leaving the name must put the line away.');
  const cries: string[] = Array.from(document.querySelectorAll<HTMLElement>('.perch'), (sprite: HTMLElement): string => getComputedStyle(sprite.querySelector('.cry')!).display === 'none' ? '' : sprite.dataset.state!);
  check(cries.join() === ',blocked,waiting,', `Only agents that need you must call for help, got ${cries.join()}.`);
  check(getComputedStyle(document.querySelector('main')!).padding === '12px' &&
    getComputedStyle(document.getElementById('agents')!).gap === '8px', 'Roster padding and gaps must preserve panel space.');
  for (const control of Array.from(document.querySelectorAll<HTMLButtonElement>('.bottom-bar-controls > button:not([hidden])'))) {
    const icon: DOMRect = control.querySelector('svg')!.getBoundingClientRect();
    const text: DOMRect = control.querySelector('span')!.getBoundingClientRect();
    check(control.getBoundingClientRect().height === 40 && icon.right <= text.left &&
      Math.abs(icon.top + icon.height / 2 - text.top - text.height / 2) <= 1,
    'Footer controls must keep 40px targets with icons beside their labels.');
    const controlStyle: CSSStyleDeclaration = getComputedStyle(control);
    check(controlStyle.borderRadius === '8px' && controlStyle.borderLeftWidth === '0px' && controlStyle.borderTopWidth === '0px',
      'Footer tiles must highlight as inset rounded pills, without square edges or dividers.');
  }
  const header: HTMLElement = document.querySelector('header')!;
  check(header.contains(button('view-options-button')) && header.contains(button('motion')) && header.contains(button('needs-you')), 'The red number, Filter and sort, and Pause must share the top row.');
  const summaryControl: HTMLElement = document.getElementById('summary')!;
  const sortControl: HTMLSelectElement = document.getElementById('agent-sort') as HTMLSelectElement;
  const originalSummary: string = summaryControl.textContent!;
  check(originalSummary === '4 companions · 2 need help', `The summary must count blocked and waiting companions, got ${originalSummary}.`);
  check(summaryControl.parentElement!.getBoundingClientRect().height <= 1, 'The count line must take no space while nothing is filtered or stale.');
  check(button('needs-you').textContent === '2' && button('needs-you').getAttribute('aria-label') === '2 agents need you. Go to the next one', 'The red number must count the agents that need you.');
  const rowCentres: number[] = [document.querySelector('h1')!, button('needs-you'), button('view-options-button'), button('motion'), button('more-button')].map((node: Element): number => {
    const bounds: DOMRect = node.getBoundingClientRect();
    return bounds.top + bounds.height / 2;
  });
  check(Math.max(...rowCentres) - Math.min(...rowCentres) <= 1 && header.offsetHeight <= 49, 'The top row must stay one line.');
  const jumps: string[] = [];
  for (let press: number = 0; press < 3; press++) {
    button('needs-you').click();
    jumps.push(fixture.calls.filter((call): boolean => call.name === 'focus').at(-1)!.input!.id);
  }
  check(jumps.join() === 'fixture-1,fixture-2,fixture-1', `The red number must walk the agents that need you and start again, got ${jumps.join()}.`);
  const rowFocus: number = fixture.calls.filter((call): boolean => call.name === 'focus').length;
  firstCard().querySelector<HTMLButtonElement>('.open')!.click();
  check(fixture.calls.filter((call): boolean => call.name === 'focus').length === rowFocus + 1, 'Clicking a name must go to its agent.');
  const originalSort: string = sortControl.value;
  check(document.getElementById('view-options')!.contains(sortControl) && sortControl.getClientRects().length === 0,
    'Sort options must live in the closed popover, not reserve toolbar space.');
  sortControl.value = originalSort;
  check(document.getElementById('order-note') === null && document.querySelector('header > p') === null, 'Permanent help text and the header subtitle must not consume panel space.');
  const usageTooltip: HTMLElement = document.getElementById('usage-tooltip')!;
  check(usageTooltip.hasAttribute('popover') && !usageTooltip.matches(':popover-open') && usageTooltip.getClientRects().length === 0, 'Usage help must stay out of the layout until requested.');
  check(getComputedStyle(document.querySelector('h1')!).fontSize === '13px', 'Panel heading must use the compact size.');
  const originalWorkspace: string = fixture.agents[0].workspace;
  const originalAgent: string = fixture.agents[0].agent;
  const originalTitle: string = fixture.agents[0].title;
  fixture.agents[0].title = 'A very long agent task title that must truncate without widening the narrow panel';
  fixture.agents[0].workspace = 'A long workspace name that must remain on one line instead of expanding the agent card';
  fixture.agents[0].agent = 'A long agent label that must truncate instead of expanding the card';
  await refresh();
  check(document.documentElement.scrollWidth <= innerWidth, 'Long task and agent names must not widen the panel.');
  check(firstCard().scrollWidth <= firstCard().clientWidth && firstCard().offsetHeight === 24, 'A long title must truncate inside its 24px row.');
  const agentIcon: HTMLButtonElement = firstCard().querySelector('.agent-icon')!;
  const iconBounds: DOMRect = agentIcon.getBoundingClientRect();
  const gripBounds: DOMRect = firstCard().querySelector('.drag-grip')!.getBoundingClientRect();
  const ballBounds: DOMRect = select().getBoundingClientRect();
  const rowBounds: DOMRect = firstCard().getBoundingClientRect();
  for (const bounds of [iconBounds, gripBounds, ballBounds]) {
    check(bounds.width === 24 && bounds.height === 24, 'Icon controls must share a 24px square click target.');
    check(Math.abs(bounds.top - rowBounds.top) <= 1 && bounds.right <= rowBounds.right, 'Row controls must sit inside their row.');
  }
  check(gripBounds.right <= iconBounds.left && iconBounds.right <= ballBounds.left, 'Grip, agent mark and ball must not overlap.');
  // The runner leaves the pointer over the first row, so look at another.
  check(getComputedStyle(document.querySelectorAll('.drag-grip')[3]).opacity === '0', 'The grip must stay out of sight until the row is in hand.');
  check(agentIcon.dataset.agent === 'unknown' && agentIcon.getAttribute('aria-label')!.includes(fixture.agents[0].agent), 'Unknown agent types must use a neutral fallback with the full accessible agent name.');
  const terminalFocusCalls: number = fixture.calls.filter((call): boolean => call.name === 'focus').length;
  agentIcon.click();
  check(fixture.calls.filter((call): boolean => call.name === 'focus').length === terminalFocusCalls, 'Clicking agent details must not focus the terminal.');
  const cardHeight: number = firstCard().offsetHeight;
  agentIcon.focus();
  const workspaceTooltip: HTMLElement | null = document.getElementById('workspace-tooltip');
  check(workspaceTooltip && !workspaceTooltip.hidden && workspaceTooltip.textContent === fixture.agents[0].agent, 'Agent icon tooltip must show only the agent name, without repeating project or workspace details.');
  agentIcon.dispatchEvent(new MouseEvent('mouseenter'));
  check(!workspaceTooltip.hidden, 'Moving the pointer onto a keyboard-focused workspace must keep its tooltip visible.');
  const tooltipBounds: DOMRect = workspaceTooltip.getBoundingClientRect();
  const rosterBounds: DOMRect = document.querySelector('main')!.getBoundingClientRect();
  check(tooltipBounds.width > 0 && tooltipBounds.left >= 0 && tooltipBounds.right <= innerWidth && tooltipBounds.top >= rosterBounds.top && tooltipBounds.bottom <= rosterBounds.bottom, 'Workspace tooltip must fit inside the visible roster area.');
  const workspaceBounds: DOMRect = agentIcon.getBoundingClientRect();
  const expectedLeft: number = Math.max(rosterBounds.left + 8, Math.min(workspaceBounds.left + workspaceBounds.width / 2 - tooltipBounds.width / 2, rosterBounds.right - tooltipBounds.width - 8));
  check(Math.abs(tooltipBounds.left - expectedLeft) <= 1, 'Workspace tooltip must center on its text and clamp at panel edges like Orca.');
  check(workspaceTooltip.dataset.side === 'top' && tooltipBounds.bottom < workspaceBounds.top, 'Workspace tooltip must prefer placement above its trigger.');
  check(firstCard().offsetHeight === cardHeight, 'Showing workspace details must not move other cards.');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(workspaceTooltip.hidden, 'Escape must dismiss workspace details.');
  agentIcon.blur();
  const hoverStarted: number = performance.now();
  agentIcon.dispatchEvent(new MouseEvent('mouseenter'));
  check(workspaceTooltip.hidden, 'Hover tooltip must wait instead of opening immediately.');
  await until((): boolean => !workspaceTooltip.hidden);
  check(performance.now() - hoverStarted >= 500, 'Hover tooltip must follow Orca\'s approximately 600ms delay.');
  check(!workspaceTooltip.hidden, 'Pointer entry must reveal the in-panel tooltip.');
  agentIcon.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: workspaceTooltip }));
  check(workspaceTooltip.hidden, 'Tooltip must close when leaving its trigger, like Orca\'s non-hoverable tooltip.');
  agentIcon.focus();
  const dock: HTMLElement = document.querySelector('.audio-card')!;
  const previousHeight: string = dock.style.height;
  if (!dock.hidden) {
    dock.style.height = `${dock.offsetHeight + 24}px`;
    await new Promise<number>(requestAnimationFrame);
    await new Promise<number>(requestAnimationFrame);
    check(workspaceTooltip.hidden, 'Changing Spotify height must dismiss stale tooltip geometry before it can overlap the dock.');
  }
  dock.style.height = previousHeight;
  const brandAgents: [string, string][] = [
    ['Claude Code', 'claude'],
    ['OpenAI Codex', 'codex'],
    ['OpenCode', 'opencode'],
    ['Gemini CLI', 'gemini'],
    ['GitHub Copilot', 'copilot'],
    ['Cursor', 'cursor'],
    ['Amp', 'amp'],
    ['Cline', 'cline'],
    ['Kilo Code', 'kilocode'],
    ['Roo Code', 'roocode'],
    ['Windsurf', 'windsurf'],
    ['Devin', 'devin'],
    ['Trae', 'trae'],
    ['Zencoder', 'zencoder'],
    ['Lovable', 'lovable']
  ];
  for (const [agentName, brand] of brandAgents) {
    fixture.agents[0].agent = agentName;
    await refresh();
    const mark: HTMLElement = firstCard().querySelector('.agent-icon')!;
    check(mark.dataset.agent === brand, `${agentName} must use the ${brand} brand mark.`);
    check(getComputedStyle(mark, '::before').maskImage.includes(`/assets/agents/${brand}.svg`), `${brand} must use a local theme-aware SVG mask.`);
  }
  fixture.agents[0].agent = 'Example';
  await refresh();
  check(firstCard().querySelector<HTMLElement>('.agent-icon')!.dataset.agent === 'unknown', 'Unknown agent names containing "amp" must keep the neutral fallback.');
  fixture.agents[0].workspace = originalWorkspace;
  fixture.agents[0].agent = originalAgent;
  fixture.agents[0].title = originalTitle;
  await refresh();
  agentIcon.focus();
  check(workspaceTooltip.getBoundingClientRect().width < rosterBounds.width, 'Short workspace details must use a content-sized tooltip rather than span the panel.');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  for (const card of Array.from(document.querySelectorAll<HTMLElement>('.agent-card'))) {
    const mark: HTMLElement = card.querySelector('.agent-icon')!;
    const brand: string = mark.dataset.agent!;
    check(['claude', 'codex', 'opencode', 'amp', 'cline', 'copilot', 'cursor', 'devin', 'gemini', 'kilocode', 'lovable', 'roocode', 'trae', 'windsurf', 'zencoder'].includes(brand), 'Known fixture agents must use their own brand marks.');
    check(getComputedStyle(mark, '::before').maskImage.includes(`/assets/agents/${brand}.svg`), 'Brand mark must use a local, theme-aware SVG mask.');
    const iconImage: HTMLImageElement = new Image();
    iconImage.src = new URL(`../assets/agents/${brand}.svg`, import.meta.url).href;
    await iconImage.decode();
    if (brand === 'copilot') {
      const iconSource: string = await (await fetch(iconImage.src)).text();
      check(iconSource.includes('<title>GithubCopilot</title>'), 'Copilot must use the GitHub Copilot mark.');
    }
    const badge: HTMLElement = card.querySelector('.state')!;
    const style: CSSStyleDeclaration = getComputedStyle(badge);
    check(style.width === '10px' && style.height === '10px' && style.borderRadius === '50%', 'Every agent state must use a circle.');
    check(Math.abs(badge.offsetTop + badge.offsetHeight / 2 - card.offsetHeight / 2) <= 1, 'Every state dot must sit on the middle of its row.');
    check(getComputedStyle(badge.querySelector('.state-label')!).clipPath === 'inset(50%)', 'State text must stay accessible but visually hidden.');
    if (card.dataset.state === 'working') {
      check(style.animationName === (reduceMotion ? 'none' : 'agent-working') && style.borderTopColor === 'rgb(217, 119, 6)', 'Working must use an orange indicator and respect reduced motion.');
    } else if (card.dataset.state === 'blocked' || card.dataset.state === 'waiting') {
      check(style.backgroundColor === 'rgb(220, 38, 38)', 'Permission and prompt requests must use red.');
    } else if (card.dataset.state === 'done') {
      check(style.backgroundColor === 'rgb(22, 163, 74)', 'Done must use green.');
      check(getComputedStyle(perch(card).querySelector('.sprite')!).backgroundImage.includes('Sleep'), 'Done companions must use sleeping sprites.');
    }
    const dialogueStyle: CSSStyleDeclaration = getComputedStyle(perch(card).querySelector('.companion-dialogue')!);
    const [edgeRed, edgeGreen, edgeBlue]: number[] = dialogueStyle.borderTopColor.match(/[\d.]+/g)!.map(Number);
    check(dialogueStyle.borderTopWidth === '2px' && dialogueStyle.borderTopLeftRadius === '8px', 'Every line must sit in a rounded bubble.');
    check(['blocked', 'waiting'].includes(card.dataset.state!) === (edgeRed > edgeGreen + 40 && edgeRed > edgeBlue + 40 && dialogueStyle.fontWeight === '600'), 'Only a companion that needs you gets the heavy red edge.');
    const fieldNode: HTMLElement = perch(card).closest('.field')!;
    const field: CSSStyleDeclaration = getComputedStyle(fieldNode);
    const lane: HTMLElement = perch(card).closest<HTMLElement>('.lane')!;
    const platform: CSSStyleDeclaration = getComputedStyle(lane.querySelector('.ground')!);
    const onCloud: boolean = lane.matches(':first-child:not(:only-child)');
    const [red, green, blue]: number[] = platform.backgroundColor.match(/[\d.]+/g)!.map(Number);
    const peaks: CSSStyleDeclaration = getComputedStyle(fieldNode, '::before');
    const hills: CSSStyleDeclaration = getComputedStyle(fieldNode, '::after');
    check(field.borderTopLeftRadius === '8px' && peaks.clipPath.startsWith('polygon') && hills.maskImage.includes('svg') && hills.backgroundColor !== field.backgroundColor &&
      (onCloud ? platform.maskImage.includes('svg') : platform.borderTopLeftRadius === '50%' && green > red && green > blue), 'Each sprite must stand on a cloud or a green platform with hills and mountains behind it.');
  }
  passed.push('four states render with animations and no horizontal overflow');

  // The scene follows the clock. Pin the hour, so the colour checks below do not depend on when they run.
  const realHours: () => number = Date.prototype.getHours;
  const skyAt = (hour: number): string => {
    Date.prototype.getHours = (): number => hour;
    document.dispatchEvent(new Event('visibilitychange'));
    return getComputedStyle(document.querySelector('#agents .field')!).backgroundImage.includes('f3e7b0') ? 'moon' : 'sun';
  };
  const skies: string = [8, 9, 17, 18, 12].map(skyAt).join(' ');
  check(skies === 'moon sun sun moon sun', `Night must run from 6pm to 9am, got ${skies}.`);

  // Floors by layer, checked on a bare scene, since the fixture never needs three lanes.
  const floors = (lanes: number): string[] => {
    const scene: HTMLElement = document.createElement('div');
    scene.className = 'field';
    scene.innerHTML = '<div class="lane"><span class="ground"></span></div>'.repeat(lanes);
    document.body.append(scene);
    const colours: string[] = Array.from(scene.querySelectorAll('.ground'), (ground: Element): string =>
      getComputedStyle(ground).maskImage === 'none' ? getComputedStyle(ground).backgroundColor : 'cloud');
    scene.remove();
    return colours;
  };
  const [grass]: string[] = floors(1);
  const three: string[] = floors(3);
  check(grass !== 'cloud' && floors(2).join() === `cloud,${grass}` && three[0] === 'cloud' && !['cloud', grass].includes(three[1]) && three[2] === grass,
    'Floors must be grass alone, cloud over grass, then cloud, moss and grass.');

  const blockedLine: HTMLElement = document.querySelector('.perch[data-state="blocked"] .companion-dialogue')!;
  const windowDark: number = brightness(getComputedStyle(blockedLine).backgroundColor);
  const fieldDark: number = brightness(getComputedStyle(document.querySelector('#agents .field')!).backgroundColor);
  check(windowDark < 0.25 && fieldDark < 0.35, 'A dark host must get dark bubbles and a dim field.');
  const lightHost: Record<string, string> = { '--orca-background': '#f6f6f3', '--orca-foreground': '#1c1d22', '--orca-card': '#ffffff' };
  for (const [name, value] of Object.entries(lightHost)) document.documentElement.style.setProperty(name, value);
  check(brightness(getComputedStyle(blockedLine).backgroundColor) > 0.85 &&
    brightness(getComputedStyle(document.querySelector('#agents .field')!).backgroundColor) > 0.7, 'A light host must get light bubbles and a soft field.');
  for (const name of Object.keys(lightHost)) document.documentElement.style.removeProperty(name);
  Date.prototype.getHours = realHours;
  document.dispatchEvent(new Event('visibilitychange'));
  check(document.fonts.size === 0 && getComputedStyle(document.body).fontFamily.includes('ui-rounded'), 'The round font must come from the system, with no font file loaded.');
  passed.push('windows and fields follow a dark or light host with a system font');

  check(!firstCard().querySelector('details, summary'), 'Species picker must not use an actions menu.');
  check(POKEMON.some((species: Pokemon): boolean => select().title.includes(species.name)), 'Trigger must name the current species.');
  check(Boolean(select().getAttribute('aria-label')), 'Species picker must have an accessible label.');
  check(select().getAttribute('aria-haspopup') === 'dialog' && select().getAttribute('aria-controls') === 'species-panel', 'Trigger must announce its search dialog.');
  check(Boolean(firstCard().querySelector('.species-control .pokeball[aria-hidden="true"]')), 'Poké Ball trigger must not add another row.');
  const titleBounds: DOMRect = firstCard().querySelector('h2')!.getBoundingClientRect();
  (perch().querySelector('.habitat') as HTMLButtonElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  check(document.activeElement === document.querySelector('#species-search'), 'Right-click must open search.');
  const searchRing: CSSStyleDeclaration = getComputedStyle(document.querySelector('#species-search')!);
  check(document.querySelector('#species-search')!.getBoundingClientRect().bottom + parseFloat(searchRing.outlineOffset) + parseFloat(searchRing.outlineWidth) <=
    document.querySelector('#species-results')!.getBoundingClientRect().top, 'The search focus ring must not cover the first row.');
  check(Boolean(document.querySelector('#species-results [aria-selected="true"]')), 'Current species must be marked.');
  searchSpecies('NOT A POKEMON');
  check(!document.getElementById('species-empty')!.hidden && !document.querySelector('#species-results button'), 'No-match search must show an empty state.');
  searchSpecies('PIKA');
  check(document.querySelector('#species-results')!.children.length === 1, 'Search must ignore case.');
  const callsBeforeComposition: number = fixture.calls.filter((call): boolean => call.method === 'storage.set').length;
  document.getElementById('species-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }));
  check(fixture.calls.filter((call): boolean => call.method === 'storage.set').length === callsBeforeComposition, 'Composition-confirming Enter must not choose a species.');
  const openTitleBounds: DOMRect = firstCard().querySelector('h2')!.getBoundingClientRect();
  check(titleBounds.width === openTitleBounds.width && titleBounds.height === openTitleBounds.height, 'Opening the picker must not squeeze or rewrap the title.');
  const pickerBounds: DOMRect = select().getBoundingClientRect();
  const pickerRow: DOMRect = firstCard().getBoundingClientRect();
  check(pickerBounds.right <= pickerRow.right && pickerBounds.bottom <= pickerRow.bottom + 1 && pickerBounds.top >= pickerRow.top - 1, 'Species picker must stay inside its row.');
  document.getElementById('species-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  document.getElementById('species-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await until((): boolean => !document.querySelector('#species-panel')!.matches(':popover-open'));
  check(document.activeElement === select(), 'Successful selection must restore trigger focus.');
  check(select().title.includes('Pikachu'), 'Saved trigger must name the new species.');
  await refresh();
  check(select().title.includes('Pikachu'), 'Species choice must survive refresh.');
  select().click();
  check(!document.getElementById('battle-menu')!.hidden, 'Poké Ball must open the battle commands first.');
  const ballCard: CSSStyleDeclaration = getComputedStyle(document.getElementById('species-panel')!);
  check(brightness(ballCard.backgroundColor) < 0.25, 'Popup must use the dark palette in a dark host.');
  check(ballCard.borderTopStyle === 'solid' && ballCard.borderTopWidth === '2px' && ballCard.borderTopLeftRadius === '8px' &&
    ballCard.boxShadow.includes('inset') && !ballCard.fontFamily.includes('mono'), 'The Poké Ball menu must be a Ruby window: a 2px frame with an inner band and the round font.');
  check(!document.getElementById('battle-prompt'), 'The menu must not show a "What will it do?" line.');
  for (const id of ['battle-fight', 'battle-pokemon']) {
    check(getComputedStyle(button(id)).borderTopColor === 'rgba(0, 0, 0, 0)' && button(id).scrollWidth <= button(id).clientWidth,
      'Battle commands must be plain text in the window and hold their label.');
  }
  button('battle-fight').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  check(document.activeElement === button('battle-fight'), 'Hover must move the menu cursor.');
  check(getComputedStyle(button('battle-fight'), '::before').content === '"▶"', 'The focused battle command must show the ▶ cursor.');
  button('battle-pokemon').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  check(document.activeElement === button('battle-fight'), 'Arrow keys must move focus between battle commands.');
  button('battle-fight').click();
  const panel: HTMLElement = document.getElementById('species-panel')!;
  const search: HTMLInputElement = document.getElementById('anim-search') as HTMLInputElement;
  const options = (): HTMLButtonElement[] => Array.from(document.querySelectorAll<HTMLButtonElement>('#anim-list button'));
  const values = (): string => options().map((option: HTMLButtonElement): string => option.dataset.value!).join();
  const pick = (value: string): void => options().find((option: HTMLButtonElement): boolean => option.dataset.value === value)!.click();
  const selected = (): string => options().find((option: HTMLButtonElement): boolean => option.getAttribute('aria-selected') === 'true')!.dataset.value!;
  const idle = (): boolean => options().every((option: HTMLButtonElement): boolean => option.getAttribute('aria-disabled') === 'false');
  const saves = (suffix: string): { key: string; value: unknown }[] => fixture.calls.filter((call): boolean => call.method === 'storage.set' && call.params!.key.endsWith(suffix)).map((call) => call.params as { key: string; value: unknown });
  const tagged = (): boolean => options().find((option: HTMLButtonElement): boolean => option.getAttribute('aria-selected') === 'true')!.querySelector('.tag') !== null;
  const previews = (): HTMLElement[] => options().map((option: HTMLButtonElement): HTMLElement => option.querySelector<HTMLElement>('.preview .sprite')!);
  const stateText = (state: string): string => document.querySelector(`#anim-states [data-state="${state}"]`)!.textContent!;
  check(button('battle-fight').textContent === 'Animations' && !button('battle-fight').disabled, 'The menu must offer Animations for every sprite.');
  check(!document.getElementById('battle-animations')!.hidden && document.activeElement === search, 'Opening Animations must show the page and focus the search box.');
  check(search.getAttribute('aria-label') === 'Search animations' && document.getElementById('battle-animations-label')!.textContent === 'Animations', 'The page and its search box must be named.');
  check(values() === 'idle,shock,sleep,tumbleback,walk' && selected() === 'shock', `Pikachu must list every animation with Shock selected, got ${values()}.`);
  check(options().filter((option: HTMLButtonElement): boolean => option.querySelector('.tag') !== null).map((option: HTMLButtonElement): string => option.dataset.value!).join() === 'shock' && options()[1].querySelector('.tag')!.textContent === 'default', 'Only the default animation may carry the default tag, apart from its name.');
  check(options()[1].childNodes[1].textContent === 'Shock', 'The tag must not be part of the animation name.');
  check(stateText('work') === 'WorkShock' && stateText('blocked') === 'BlockedIdle' && stateText('waiting') === 'WaitingIdle' && stateText('done') === 'DoneSleep', 'Each state button must show what that state plays.');
  check(document.querySelector('#anim-states [aria-pressed="true"]')!.getAttribute('data-state') === 'work', 'The page must open on the state of the agent.');
  // The tumble tile is on either of its two sheets, depending on the clock.
  check(previews().map((sprite: HTMLElement): string => /\/([A-Za-z]+)-Anim\.png/.exec(getComputedStyle(sprite).backgroundImage)![1]).join().replace('TumbleBack', 'Tumble') === 'Idle,Shock,Sleep,Tumble,Walk', 'Every tile must play its own sheet.');
  check(previews().every((sprite: HTMLElement): boolean => sprite.getAnimations().length === (reduceMotion ? 0 : 1)), 'Every tile must loop, and stay still with reduced motion.');
  const panelBox: DOMRect = panel.getBoundingClientRect();
  check([document.getElementById('anim-states')!, search, ...options()].every((part: HTMLElement): boolean => part.getBoundingClientRect().left >= panelBox.left && part.getBoundingClientRect().right <= panelBox.right), 'The Animations page must fit inside the popup.');
  fixture.failStorage = true;
  pick('walk');
  await until(idle);
  check(panel.matches(':popover-open') && document.activeElement === search, 'Failed saves must keep the popup open and the search box focused.');
  check(selected() === 'shock', 'A failed save must show the animation that is still saved.');
  const saveStatus: HTMLElement = document.getElementById('battle-save-status')!;
  check(saveStatus.getAttribute('role') === 'status' && saveStatus.getAttribute('aria-live') === 'polite' &&
    !saveStatus.hidden && saveStatus.textContent === 'Save failed. Try again.', 'Save failures must expose a visible polite announcement.');
  fixture.failStorage = false;
  const saveCall: typeof orca.host.call = orca.host.call;
  let releaseSave: (() => void) | undefined;
  orca.host.call = async (method: string, params: unknown): Promise<unknown> => {
    if (method === 'storage.set' && (params as { key: string }).key.endsWith('.work')) {
      await new Promise<void>((resolve): void => { releaseSave = resolve; });
    }
    return saveCall(method, params);
  };
  pick('walk');
  await until((): boolean => releaseSave !== undefined);
  check(options().every((option: HTMLButtonElement): boolean => option.getAttribute('aria-disabled') === 'true') && String(saveStatus.textContent).startsWith('Saving'), 'The list must wait while a save is pending.');
  button('motion').focus();
  releaseSave!();
  await until(idle);
  check(panel.matches(':popover-open') && document.activeElement === button('motion'), 'A save must not steal focus that moved outside the popup.');
  check(String(saveStatus.textContent) === '', 'The popup must not announce a successful save.');
  releaseSave = undefined;
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  select().click();
  button('battle-fight').click();
  const before: number = saves('.work').length;
  pick('tumbleback');
  await until((): boolean => releaseSave !== undefined);
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(document.activeElement === select(), 'Escape during a pending save must restore Poké Ball focus.');
  releaseSave!();
  await until((): boolean => saves('.work').length > before);
  orca.host.call = saveCall;
  select().click();
  button('battle-fight').click();
  check(selected() === 'tumbleback' && !tagged(), 'A saved choice must come back when the page opens again.');
  pick('walk');
  await until((): boolean => saves('.work').some((save): boolean => save.value === 'walk') && idle());
  check(panel.matches(':popover-open') && document.activeElement === search, 'Choosing an animation must keep the popup open and keep the search box focused.');
  check(selected() === 'walk' && !tagged() && stateText('work') === 'WorkWalk', 'The page must show the new choice.');
  check(perch().querySelector('.companion-dialogue')!.textContent!.startsWith('Pikachu '), 'Status dialogue must name the current Pokémon.');
  if (!document.body.classList.contains('paused') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    check(perch().querySelector('.habitat')!.classList.contains('selection-hop'), 'A successful animation choice must trigger a confirmation hop.');
    button('motion').click();
    check(!perch().querySelector('.habitat')!.classList.contains('selection-hop'), 'Pausing must clear the confirmation hop.');
    button('motion').click();
    check(!perch().querySelector('.habitat')!.classList.contains('selection-hop'), 'Resuming must not replay the confirmation hop.');
  }
  check(perch().querySelector<HTMLElement>('.sprite')!.dataset.turning === 'false', 'Walk must disable Shock turning.');
  check(saves('.work').some((save): boolean => save.value === 'walk'), 'The Work animation must save under its own key.');
  pick('tumbleback');
  await until((): boolean => saves('.work').some((save): boolean => save.value === 'tumbleback') && idle());
  const tumbleSprite: HTMLElement = perch().querySelector('.sprite')!;
  if (reduceMotion) {
    check(tumbleSprite.getAnimations().length === 0, 'Tumble must stay still with reduced motion.');
  } else {
    const tumbleAnimation: Animation = tumbleSprite.getAnimations()[0];
    tumbleAnimation.currentTime = 800;
    check(getComputedStyle(tumbleSprite).backgroundImage.includes('/Tumble-Anim.png'), 'Rightward travel must use Tumble.');
    tumbleAnimation.currentTime = 2400;
    check(getComputedStyle(tumbleSprite).backgroundImage.includes('/TumbleBack-Anim.png'), 'Leftward travel must use TumbleBack.');
  }
  pick('shock');
  await until((): boolean => saves('.work').filter((save): boolean => save.value === '').length === 1 && idle());
  check(selected() === 'shock' && tagged(), 'Choosing the default animation must clear the agent choice so it follows the default.');
  const doneButton: HTMLButtonElement = document.querySelector('#anim-states [data-state="done"]')!;
  doneButton.click();
  check(doneButton.getAttribute('aria-pressed') === 'true' && selected() === 'sleep' && stateText('done') === 'DoneSleep', 'The Done button must show the Done animation.');
  check(options().find((option: HTMLButtonElement): boolean => option.dataset.value === 'sleep')!.querySelector('.tag') !== null, 'The default tag must follow the state.');
  pick('walk');
  await until((): boolean => saves('.done').some((save): boolean => save.value === 'walk') && idle());
  check(stateText('done') === 'DoneWalk' && stateText('work') === 'WorkShock', 'Each state must keep its own choice.');
  check(saves('.done').every((save): boolean => save.key.endsWith('.done')), 'Done must save under its own key.');
  search.value = 'tum';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  check(values() === 'tumbleback' && document.getElementById('anim-empty')!.hidden, 'Search must filter the list by name.');
  search.value = 'zzz';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  check(values() === '' && !document.getElementById('anim-empty')!.hidden, 'Search must say when nothing matches.');
  search.value = '';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  const columnCount: number = getComputedStyle(document.getElementById('anim-list')!).gridTemplateColumns.split(' ').length;
  const cursor = (): number => options().findIndex((option: HTMLButtonElement): boolean => option.id === search.getAttribute('aria-activedescendant'));
  const press = (key: string): void => { search.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); };
  const firstTile: HTMLButtonElement = options()[0];
  press('ArrowDown');
  check(cursor() === (columnCount < 5 ? columnCount : 0) && options()[0] === firstTile, 'Down must move one row and keep the tiles in place.');
  press('ArrowUp');
  press('ArrowRight');
  check(cursor() === 1, 'Right must move one tile.');
  press('Enter');
  await until((): boolean => saves('.done').some((save): boolean => save.value === 'shock') && idle());
  check(stateText('done') === 'DoneShock', 'Arrow keys and Enter in the search box must choose an animation.');
  pick('sleep');
  await until((): boolean => saves('.done').filter((save): boolean => save.value === '').length === 1 && idle());
  passed.push('Pikachu work animation choice saves and switches immediately');
  check(!document.getElementById('battle-back'), 'Popup must not include a Back button.');
  document.getElementById('species-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(fixture.calls.filter((call): boolean => call.method === 'storage.set').every((call): boolean => call.params!.key.length <= 256), 'Storage keys must be bounded.');
  (document.querySelector('.habitat') as HTMLButtonElement).click();
  await until((): boolean => !(document.querySelector('.habitat') as HTMLButtonElement).disabled);
  check(fixture.calls.some((call): boolean => call.name === 'focus'), 'Sprite click must request focus.');
  passed.push('species persistence and click-to-focus bridge');
  const lastMenu: HTMLElement = document.querySelector('.agent-card:last-child .species-picker')!;
  lastMenu.scrollIntoView({ block: 'nearest' });
  await new Promise<number>(requestAnimationFrame);
  lastMenu.click();
  const menuBounds: DOMRect = document.getElementById('species-panel')!.getBoundingClientRect();
  const scrollBounds: DOMRect = document.querySelector('main')!.getBoundingClientRect();
  check(menuBounds.left >= 0 && menuBounds.right <= innerWidth && menuBounds.top >= scrollBounds.top && menuBounds.bottom <= scrollBounds.bottom, 'Last-card species picker must remain reachable.');
  document.getElementById('species-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(document.activeElement === lastMenu && !document.getElementById('species-panel')!.matches(':popover-open'), 'Escape must close and restore trigger focus.');
  lastMenu.click();
  document.getElementById('species-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  check(document.getElementById('species-panel')!.matches(':popover-open'), 'Tab must allow navigation between battle controls.');
  button('motion').focus();
  button('motion').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }));
  check(document.getElementById('species-panel')!.matches(':popover-open'), 'Composing Escape outside the manual popup must not close it.');
  button('motion').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(!document.getElementById('species-panel')!.matches(':popover-open') && document.activeElement === lastMenu, 'Escape outside the manual popup must close it and restore trigger focus.');
  lastMenu.click();
  (lastMenu.closest('.project-group')!.querySelector('.project-toggle') as HTMLButtonElement).click();
  check(!document.getElementById('species-panel')!.matches(':popover-open'), 'Collapsing the owner project must close picker.');
  (lastMenu.closest('.project-group')!.querySelector('.project-toggle') as HTMLButtonElement).click();
  document.querySelector('main')!.scrollTop = 0;

  if (!document.body.classList.contains('paused')) button('motion').click();
  check(document.body.classList.contains('paused'), 'Pause must stop motion.');
  check(document.getAnimations().every((animation: Animation): boolean => animation.playState !== 'running'), 'Pause must stop sprite and CSS animations.');
  const pikachu: Pokemon = POKEMON.find((species: Pokemon): boolean => species.id === 25)!;
  for (const state of ['done', 'working'] as const) {
    fixture.agents[0].state = state;
    fixture.emit('agent.status.changed', { paneKey: 'tab:0', state });
    check(liveDialogue.textContent === (state === 'done' ? 'Pikachu is done and rests' : 'Pikachu works'), 'Live dialogue must describe the current state.');
    const badge: HTMLElement = firstCard().querySelector('.state')!;
    const badgeStyle: CSSStyleDeclaration = getComputedStyle(badge);
    check(badge.textContent === (state === 'done' ? 'Done' : 'Working'), 'Status must retain its accessible text.');
    if (state === 'done') {
      check(badgeStyle.width === '10px' && badgeStyle.height === '10px' && badgeStyle.borderRadius === '50%', 'Done must render as a small circle.');
      check(getComputedStyle(badge.querySelector('.state-label')!).clipPath === 'inset(50%)', 'Done text must be visually hidden.');
    } else {
      check(getComputedStyle(badge.querySelector('.state-label')!).clipPath === 'inset(50%)', 'Working must keep the status text visually hidden.');
      check(badgeStyle.borderTopColor === 'rgb(217, 119, 6)' && badgeStyle.animationName === 'none', 'Paused working loader must retain its orange indicator without motion.');
    }
    const sprite: HTMLElement = perch().querySelector('.sprite')!;
    const sheet: SpriteAnimation = state === 'done' ? pikachu.animations.sleep : pikachu.animations.shock!;
    const image: HTMLImageElement = new Image();
    image.src = new URL(sheet.path, new URL('../panel/sprites.ts', import.meta.url)).href;
    await image.decode();
    const canvas: HTMLCanvasElement = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = sheet.height;
    const context: CanvasRenderingContext2D = canvas.getContext('2d')!;
    context.drawImage(image, 0, -sheet.row * sheet.height);
    const pixels: Uint8ClampedArray = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let lastOpaqueRow: number = -1;
    for (let y: number = 0; y < canvas.height; y++) {
      for (let x: number = 0; x < canvas.width; x++) {
        if (pixels[(y * canvas.width + x) * 4 + 3] > 0) lastOpaqueRow = y;
      }
    }
    check(lastOpaqueRow >= 0, `${state} animation must contain visible pixels.`);
    const spriteBounds: DOMRect = sprite.getBoundingClientRect();
    const groundBounds: DOMRect = perch().closest('.lane')!.querySelector('.ground')!.getBoundingClientRect();
    const visibleBottom: number = spriteBounds.bottom - (sheet.height - 1 - lastOpaqueRow) * spriteBounds.height / sheet.height;
    const groundLevel: number = groundBounds.top + groundBounds.height / 2;
    const clearance: number = state === 'working' ? 2 * (sheet.scale ?? pikachu.scale) + 1 : 1;
    check(visibleBottom <= groundLevel + 1 && groundLevel - visibleBottom <= clearance, `${state} Pikachu must stay above the grass with only source-frame clearance, including while motion is paused.`);
  }
  passed.push('sleeping and working Pikachu touch grass with state-specific grounding');
  if (!reduceMotion) button('motion').click();
  passed.push('pause and resume all motion');

  const request: typeof orca.plugin.request = orca.plugin.request;
  let resolveRoster: ((roster: Roster) => void) | undefined;
  const oldRoster: Roster = { agents: fixture.agents.map((agent: AgentRow): AgentRow => ({ ...agent })), partial: false };
  orca.plugin.request = async (name: string, input?: unknown): Promise<unknown> => {
    if (name === 'roster' && !resolveRoster) return new Promise<Roster>((resolve): void => { resolveRoster = resolve; });
    return request(name, input);
  };
  button('refresh').click();
  await until((): boolean => resolveRoster !== undefined);
  fixture.agents[0].state = 'blocked';
  fixture.emit('agent.status.changed', { paneKey: 'tab:0', state: 'blocked' });
  resolveRoster!(oldRoster);
  await until((): boolean => !button('refresh').disabled);
  check(firstCard().dataset.state === 'blocked', 'Late roster must not overwrite a newer status event.');
  orca.plugin.request = request;
  passed.push('newer status wins over a deferred roster response');

  fixture.failStorage = true;
  chooseSpecies('Eevee');
  await until((): boolean => !document.getElementById('error')!.hidden);
  check(document.getElementById('species-panel')!.matches(':popover-open'), 'Failed save must leave picker usable.');
  await refresh();
  check(!document.getElementById('error')!.hidden, 'Roster refresh must not hide save failure.');
  check(select().title.includes('Pikachu'), 'Failed save must retain previous choice.');
  fixture.failStorage = false;
  searchSpecies('Pikachu');
  (document.querySelector('#species-results button') as HTMLButtonElement).click();
  await until((): boolean => !document.getElementById('species-panel')!.matches(':popover-open'));
  check(document.getElementById('error')!.hidden, 'Picker must support retry after a failed save.');
  select().click();
  button('motion').focus();
  button('motion').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  check(!document.getElementById('species-panel')!.matches(':popover-open'), 'Outside pointer must dismiss picker.');
  check(document.activeElement === button('motion'), 'Outside dismissal must not steal focus.');
  passed.push('save failure remains visible after successful roster refresh');

  fixture.failRoster = true;
  await refresh();
  fixture.emit('agent.status.changed', { paneKey: 'tab:0', state: 'working' });
  check(document.getElementById('summary')!.textContent!.includes('stale'), 'Status event must not hide stale roster.');
  fixture.failRoster = false;
  await refresh();
  passed.push('failed roster remains stale during live events');

  const call: typeof orca.host.call = orca.host.call;
  const resolveChoices: Map<string, (value: unknown) => void> = new Map();
  orca.host.call = async (method: string, params: unknown): Promise<unknown> => {
    const key: string = (params as { key: string }).key;
    if (method === 'storage.get' && key.startsWith('pokemon.v1:')) return new Promise<unknown>((resolve): void => { resolveChoices.set(key, resolve); });
    return call(method, params);
  };
  fixture.agents.push({ ...fixture.agents[0], id: 'late-choice', paneKey: 'tab:late' });
  await refresh();
  await until((): boolean => resolveChoices.size === 5);
  const removed: HTMLElement = perch(document.querySelector('.agent-card:last-child')!).querySelector('.sprite')!;
  fixture.agents.pop();
  await refresh();
  for (const [key, resolveChoice] of resolveChoices) resolveChoice({ value: key.endsWith('.work') ? 'shock' : /\.(blocked|waiting|done)$/.test(key) ? '' : 25 });
  await new Promise<number>(requestAnimationFrame);
  check(!removed.isConnected && removed.getAnimations().length === 0, 'Removed sprite must not restart after late storage read.');
  orca.host.call = call;
  passed.push('late storage response cannot revive removed sprite animations');

  const otherProject: AgentRow = { ...fixture.agents[3] };
  fixture.agents[3].projectId = 'order-write-project';
  fixture.agents[3].projectName = 'Order write project';
  await refresh();
  await new Promise<number>(requestAnimationFrame);
  const cardGrip: HTMLButtonElement = firstCard().querySelector('.drag-grip')!;
  const moveDown: () => void = (): void => {
    cardGrip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  };
  let orderCallsStart: number = fixture.calls.length;
  moveDown();
  await new Promise<number>(requestAnimationFrame);
  let orderWrites: string[] = fixture.calls.slice(orderCallsStart).filter((entry): boolean => entry.method === 'storage.set').map((entry): string => entry.params!.key);
  check(orderWrites.length === 1 && orderWrites[0] === 'cards.order.v1', 'Moving a card must write only card order, never stale project order from another panel.');
  const projectGrip: HTMLButtonElement = cardGrip.closest('.project-group')!.querySelector('.project-grip')!;
  orderCallsStart = fixture.calls.length;
  projectGrip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await new Promise<number>(requestAnimationFrame);
  orderWrites = fixture.calls.slice(orderCallsStart).filter((entry): boolean => entry.method === 'storage.set').map((entry): string => entry.params!.key);
  check(orderWrites.length === 1 && orderWrites[0] === 'projects.order.v1', 'Moving a project must write only project order, never stale card order from another panel.');

  let releaseOrder: (() => void) | undefined;
  orca.host.call = async (method: string, params: unknown): Promise<unknown> => {
    if (method === 'storage.set' && (params as { key: string }).key === 'cards.order.v1' && !releaseOrder) {
      await new Promise<void>((resolve): void => { releaseOrder = resolve; });
    }
    return call(method, params);
  };
  orderCallsStart = fixture.calls.length;
  moveDown();
  await until((): boolean => releaseOrder !== undefined);
  projectGrip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  cardGrip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  const expectedCardOrder: string[] = Array.from(cardGrip.closest('.project-agents')!.children, (card: Element): string => (card as HTMLElement).dataset.orderKey!);
  releaseOrder!();
  await new Promise<number>(requestAnimationFrame);
  orca.host.call = call;
  orderWrites = fixture.calls.slice(orderCallsStart).filter((entry): boolean => entry.method === 'storage.set').map((entry): string => entry.params!.key);
  check(orderWrites.includes('cards.order.v1') && orderWrites.filter((key: string): boolean => key === 'projects.order.v1').length === 1, 'Serialized card saves must retain a pending project move without writing project order twice.');
  const savedCards: { value: string[] } = await call('storage.get', { key: 'cards.order.v1' }) as { value: string[] };
  check(JSON.stringify(savedCards.value.filter((key: string): boolean => expectedCardOrder.includes(key))) === JSON.stringify(expectedCardOrder), 'A card move queued during another save must persist the latest card order.');
  fixture.agents[3] = otherProject;
  await refresh();
  passed.push('card and project order writes stay independent across serialized moves');

  const originalAgents: AgentRow[] = fixture.agents;
  fixture.agents = Array.from({ length: 20 }, (_: unknown, index: number): AgentRow => ({ ...originalAgents[0], id: `scroll-agent-${index}`, paneKey: `tab:scroll-${index}` }));
  await refresh();
  const scroller: HTMLElement = document.querySelector('main')!;
  const spotify: HTMLElement = document.querySelector('.audio-card')!;
  const spotifyTop: number = spotify.getBoundingClientRect().top;
  const bottomBar: DOMRect = document.querySelector('.bottom-bar')!.getBoundingClientRect();
  check(Math.abs(bottomBar.bottom - innerHeight) <= 1, 'Bottom controls must stay at the viewport bottom.');
  check(scroller.scrollHeight > scroller.clientHeight, 'Many agents must scroll inside the roster area.');
  scroller.scrollTop = scroller.scrollHeight;
  await new Promise<number>(requestAnimationFrame);
  check(scroller.scrollTop > 0, 'Roster must scroll independently.');
  check(Math.abs(spotify.getBoundingClientRect().top - spotifyTop) <= 1, 'Spotify must stay pinned while agents scroll.');
  if (spotify.hidden) {
    check(Math.abs(scroller.getBoundingClientRect().bottom - bottomBar.top) <= 1, 'Disabled Spotify must release its space above the bottom controls to the roster.');
  } else {
    check(Math.abs(spotify.getBoundingClientRect().bottom - (bottomBar.top - 10)) <= 1, 'Spotify must remain above the bottom controls.');
    check(scroller.getBoundingClientRect().bottom <= spotifyTop, 'Pinned Spotify must not cover the agent area.');
  }
  fixture.agents = originalAgents;
  await refresh();
  scroller.scrollTop = 0;
  passed.push('many-agent scrolling keeps Spotify pinned without overlap');

  fixture.agents = [];
  await refresh();
  check(!document.getElementById('empty')!.hidden && document.querySelectorAll('.agent-card').length === 0, 'Empty crew must show empty state.');
  const emptyBall: DOMRect = document.querySelector('#empty .field[aria-hidden="true"] .pokeball')!.getBoundingClientRect();
  check(emptyBall.width === 16 && emptyBall.height === 16, 'Empty crew must show the Poké Ball on the grass.');
  passed.push('empty roster removes old cards');
  return passed;
}
