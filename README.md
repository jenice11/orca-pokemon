# Pokémon Agents for Orca

A Pokémon companion panel for [Orca](https://www.onorca.dev/). Each live terminal agent gets a sprite that reflects its status. Click a Pokémon to focus its agent, or search for a different species from its Poké Ball.

<p>
  <a href="https://orca.dev"><img src="https://img.shields.io/badge/Orca-1.4.250%2B-49c4a7" alt="Orca 1.4.250 or newer"></a>
</p>

## Install

Requires **Orca desktop 1.4.250 or newer**, with plugins enabled.

1. Open **Settings → Plugins**.
2. Choose **Add plugin → From a Git URL…** and enter:

   ```text
   https://github.com/jenice11/orca-pokemon
   ```

   The plugin is not in Orca's catalog yet; this installs it directly from Git. Orca resolves the default branch and pins the installed copy to that commit, so it will not automatically follow later branch changes.
3. Review the requested access before approving. Pokémon Agents runs as a **trusted Node worker with your user account's machine access**, not as a sandboxed panel. It requests workspace read/write, agent read, and plugin-owned storage access.
4. Open **Pokémon Agents** from the right sidebar.

No Node.js, npm, or build step is needed to install or use the plugin. The macOS Spotify helper is bundled for Apple Silicon; Windows uses the bundled PowerShell/C# helper where process-specific capture is supported.

The worker checks standard macOS app locations and the standard Windows Orca install path when the GUI's `PATH` does not include the CLI. Native rendering and terminal focus have been verified on macOS. Windows helper compilation and its synthetic self-test pass; live Windows audio capture, Linux, and SSH navigation have not been live-tested.

## Available Pokemon

Bulbasaur, Charmander, Squirtle, Pikachu, Jigglypuff, Meowth, Psyduck, Gengar, Cubone, Eevee, Snorlax, Dragonite, Mew, Pichu, Togepi, Suicune, Piplup, Sylveon, Rowlet, Mimikyu, Scorbunny, and Yamper.

## Features

| Feature | Behavior |
| --- | --- |
| Live companions | Status-driven animations for working, blocked, waiting, and done terminal agents |
| Click to focus | Switches to the exact agent terminal using a freshly resolved Orca handle |
| 22 Pokémon | Pick a species per workspace and pane; every Pokémon can play any of its animations in any agent state; Pikachu also has Shock and Tumble, and imported sprites offer every animation in their zip |
| Project controls | Group, filter, sort, collapse, and manually reorder agents and projects |
| Accessible controls | Keyboard navigation, status labels, a motion toggle, and reduced-motion support |
| Offline sprites | 69 bundled animation sheets; no runtime downloads, telemetry, or external requests |
| Audio visualizer | Optional; requires explicit permission. macOS 26+ captures Spotify only; Windows uses Spotify-only capture where available and offers separately consented all-app capture otherwise |

“Done” reflects Orca's status; it does not prove the agent's task succeeded.

## Use

1. Start an agent in an Orca terminal and open **Pokémon Agents** in the right sidebar.
2. Each repo has one scene with all its Pokémon, and a list of names under it. Click a Pokémon or its name, or use Tab and Enter on the name, to focus the terminal. Point at either one to see which goes with which and what it is doing; **help** stays over every agent that is waiting on you. The scene follows your clock: sun by day, moon and stars from 6pm to 9am.
3. Click the Poké Ball at the end of the agent's row, then choose Pokémon to search names (case-insensitive). The current species is marked. Use Arrow Up/Down and Enter to choose, or Escape to close. Choosing saves immediately, updates the sprite, closes the picker, and returns focus to the Poké Ball. Right-clicking the Pokémon opens search directly. Failed saves keep the previous species, show an error, and leave search usable. Clicking outside dismisses without taking focus. The star at the end of a row (or Shift+Enter) makes that Pokémon the default for every agent of the same kind, for example all Claude agents; press it again to remove the default. An agent you chose a Pokémon for keeps its choice. Agents without a name have no star.
4. The red number beside the title counts the agents waiting on you. Click it to focus the next one.
5. Use **Pause** to stop animations, or **⋯**, then **Refresh**, to reconcile the roster and refresh permitted audio capture.

The Poké Ball opens a battle-style popup. Choose **Pokémon** to search species, or **Animations** to choose what the sprite plays in each state. The Animations page shows four state buttons (Work, Blocked, Waiting, Done, each showing what it plays now) and a searchable grid of every animation the sprite has, each tile playing itself. The state of the agent is selected when the page opens. Any animation can be used in any state. The animation the sprite plays by default in that state carries a **default** tag. Choosing the tagged animation makes the agent follow the default again. Choosing another one is saved for this agent only. The popup stays open after a choice so you can set the other states. In the search box, Up and Down move by a row, Left and Right move by one tile while the box is empty, and Enter chooses. Escape closes the popup. Shock turns in eight directions. Tumble plays left to right, then TumbleBack plays right to left, looping every 3.6 seconds. Every other animation loops in place. The default for Work is Shock when the sprite has it, otherwise Walk. The defaults for Blocked, Waiting and Done are Idle, Idle and Sleep. For imported sprites you can change these defaults on the sprite's Customize page.

## Your own sprites

Open **Sprites** in the bottom bar, press **Import** and select one `.zip` of a sprite folder. The folder holds `pack.json` (your own art) or `AnimData.xml` (a [PMD SpriteCollab](https://github.com/PMDCollab/SpriteCollab) folder) together with its PNG sheets. Loose files and other archive types (RAR, 7z, tar) are not accepted. If the zip has animations besides Walk, Idle and Sleep, a list opens with every usable animation ticked: press **Import** to keep them all, or untick the ones you do not want (**Clear** unticks them all); only the ticked ones are stored. The **i** button next to the title shows a short guide. Imported sprites are saved on this machine only. Each sprite has a **⋯** button with a menu to rename it (Edit name), customize it (speed and the animation of each state) and delete it (press Delete twice to confirm), all in the same popup, and messages appear just above it.

The full guide, with the `pack.json` format, the frame layout, limits and what each message means, is in [docs/SPRITES.md](docs/SPRITES.md).

## Arrange agents

Use the **Filter and sort agents** icon beside Pause to open status and sort options. Filter by Working, Needs help, or Done; **All statuses** restores the full roster, including agents without a recognized status. **Needs help** covers every agent Orca reports as blocked or waiting for you. Unreported statuses are never assumed to be done. Filtered counts show matching/total agents. The active status appears beside the icon; click its × to clear only the filter, keeping your sort and order. Empty projects disappear, but saved order and collapsed groups are retained. Status changes update matches immediately. Filter and sort choices last until the panel reloads. Press Escape, click outside, or click the icon again to close the popup.

- Agents are grouped by project, with a collapsible heading. A collapsed heading shows one status dot per agent and how many are waiting on you. A brand icon sits on each agent's row for Claude, Codex, OpenCode, Gemini CLI, GitHub Copilot, Cursor, Amp, Cline, Kilo Code, Roo Code, Windsurf, Devin, Trae, Zencoder, and Lovable. Hover, focus, or click the icon for the agent name only; clicking the Pokémon or the name still focuses its terminal. Other agent types use a neutral terminal mark.
- **Manual** is the default. Point at a row and drag its grip within its project, or focus the grip and use **Arrow Up** or **Arrow Down**. The Pokémon stand in the same order as the rows.
- Drag a project heading's grip to rearrange whole groups, or focus the grip and use **Arrow Up** or **Arrow Down**. Project order is saved independently of agent order. Collapsing a group is preserved during refreshes, not across panel reloads.
- Manual order is saved across refreshes and panel reloads. New agents append at the end; temporarily absent agents retain their place when they return.
- **Needs attention first** puts blocked and waiting agents first within each project. **Name** sorts agent titles within each project. These views do not replace your manual order or move projects.
- Status updates do not shuffle rows. Select a sort or choose **Refresh** to apply it again. Choose **Manual** before rearranging.

Saved order contains hashed agent and project identities, not agent names or workspace paths. Projects use repository identity and execution host, so matching display names do not merge unrelated repositories. Older rosters without repository identity fall back to separate workspace groups. Existing species choices and manual agent order are retained. Save failures keep your local arrangement and show an error; move an agent or project again to retry. Concurrent panels use last-writer-wins storage.

If saved order cannot be read, moves stay local to protect existing saved positions. After storage recovers, choose **Refresh** to reload saved order and resume saving.

## Spotify visualizer

The **Spotify** or **All apps** button opens the consent prompt. Once enabled, the same button turns capture off and revokes permission. Windows uses Spotify process loopback where supported. If Spotify-only capture is unavailable, the panel offers a separate all-app permission; it never reuses Spotify-only consent for that broader scope.

1. Play Spotify on this computer. Spotify Connect playback on another device cannot be captured here.
2. Choose **Allow Spotify visualizer**, read the confirmation popup, and choose **Allow**. **No** or Escape closes it without granting permission. On macOS, if asked, approve system-audio recording for the helper or its responsible host in **System Settings → Privacy & Security → Screen & System Audio Recording**.
3. Hide or close the panel to end capture. Automatic start is off by default.

Permission is off by default. The **Spotify** or **All apps** button opens the confirmation; **No** grants nothing. After **Allow** is saved and verified, capture starts in the current visible panel and on future opens or reloads. On Windows without process-specific capture, the prompt explains that fallback audio includes shared-mode audio routed to the default output device. Allowing it saves a separate all-app permission; prior Spotify-only consent cannot authorize it. Once enabled, the same button turns capture off and revokes the active scope's permission, never a peer panel's capture. Closing the panel stops capture but keeps the remembered choice. This does not bypass macOS audio permission. There are no manual Start or Stop buttons.

Quickly switching away and back may show **Waiting for previous capture to stop…** for about 5 seconds. Automatic start waits for that session to end instead of taking it over.

On macOS 26 or newer, the helper uses an audio-only Core Audio tap filtered to Spotify (`com.spotify.client`). Windows uses shared-mode WASAPI process loopback for Spotify and its child processes where supported. Only when that is unavailable does the panel offer an explicit all-app fallback: shared-mode audio from apps and system sounds routed to the default output device. Other output devices and exclusive-mode streams may not be included. This fallback requires its own remembered consent and is never enabled by Spotify-only permission. Neither path captures the microphone or screen. Samples stay in memory; only frequency-band levels reach the panel. No audio is recorded, saved, or uploaded. Windows launches the bundled helper through Windows PowerShell; it compiles in memory and needs no separate runtime download.

Silence shows sleeping Snorlax instead of the bars; audio input restores the visualizer. A loader appears until the first captured frame arrives. Silence means all captured frequency bands are below the helper's display floor, not proof that Spotify is stopped. If no bars appear, confirm Spotify is playing locally and check the permission above. Protected playback, device changes, or Spotify's process attribution can prevent capture. Pausing motion pauses the display, not capture. Hiding or closing the panel requests a stop, with a 5-second lease timeout if the connection is lost. Reopening starts capture again only if saved permission is verified as literal `true`. Capture waits for a previous session to stop and never takes it over. A failed start does not retry in a loop; reopen the panel to try again.

Click **Refresh** to update the agent list and restart audio capture when saved permission is enabled. Capture waits for its previous helper to close before restarting. Automatic roster updates do not restart capture, and Refresh never takes over another panel's session or grants permission.

## Permissions and privacy

The plugin runs a **trusted Node worker with your user account's machine access**. Its declared capabilities are:

| Capability | Purpose |
| --- | --- |
| `workspace:read` | Workspace context and lifecycle events |
| `workspace:write` | Workspace and terminal navigation |
| `agent:read` | Live agent status events |
| `storage:own` | Persist Pokémon choices and audio-consent settings in plugin-private storage |

Orca's plugin API cannot list agents across all workspaces or focus an individual terminal. The worker bridges those gaps with the documented `worktree ps`, `terminal list`, and `terminal switch` CLI commands. It passes fixed argument shapes without a shell and validates agent identities and navigation receipts.

CLI responses include conversation metadata and terminal previews. The worker discards these except the displayed agent title, kind, state, workspace label, and routing identity. Raw responses and previews are not stored or logged. Persistent storage contains species numbers under hashed identity keys, your Spotify-only automatic-start choice, and a separate all-app audio choice if you explicitly allow the fallback.

The plugin does not submit terminal input, launch agents, access the microphone, or send data to an external service. Optional audio capture requires remembered explicit consent; macOS also requires separate system-audio permission. On Windows, all-app consent is requested only when Spotify-only process loopback is unavailable, and remains separate from Spotify-only consent. These are intended behaviors, not sandbox guarantees: trusted worker code has broader machine authority.

## Limitations

- Shows proven live **terminal-backed agents** on this runtime and its reachable SSH workspaces, not structured chats or separately paired servers.
- Some background terminal exits or disconnections produce no lifecycle event. Use **Refresh** if a departed agent remains visible.
- Choices follow workspace/pane identity. Recreating a terminal can give it a new identity.
- The panel uses Orca's right sidebar. Orca 1.4.250 cannot stack Explorer above it.
- The CLI bridge depends on Orca's response formats. See [API verification](API-VERIFICATION.md) for the checked contracts.

## Development

<details>
<summary>Local setup and validation</summary>

Clone this repository and inspect the requested access:

```sh
git clone https://github.com/jenice11/orca-pokemon.git
cd orca-pokemon
orca plugin validate . --json
orca plugin inspect . --json
```

Load the folder as a development plugin:

```sh
orca plugin dev load . --json
```

Orca returns an approval fingerprint and the exact command needed to approve it. Review the access before approving; agents must ask the user before approving plugin permissions. Do not reuse a fingerprint from another plugin or version.

After approval, open the panel:

```sh
orca plugin open local.pokemon-agents --panel pokemon-agents --json
```

This local loading mode hot-reloads the folder: later code edits run under its existing approval unless the requested access changes. To unload it:

```sh
orca plugin dev unload . --json
```

For development checks:

```sh
npm ci
node node_modules/playwright/cli.js install chromium
npm run verify
npm run test:browser
```

The browser command starts its own loopback fixture server on an available port and closes it afterward. It runs the main, filtering, ordering, project, audio, and consent suites at 260, 320, and 480 px. The main suite also runs with reduced motion. Reload checks preserve their scenario's storage; other cases use fresh browser storage and a mock Orca bridge. Tests do not change live plugin settings.

Targeted layout checks also cover 320/400 px heights and doubled text sizes, not OS or browser zoom.

Live-region tests verify announcement text and suppress unchanged refresh updates. They do not verify spoken output from VoiceOver or another screen reader.

</details>

## Credits and asset rights

- **Original concept:** [mathieucroset/herdr-pokemon-agents](https://github.com/mathieucroset/herdr-pokemon-agents), an MIT-licensed Herdr mod.
- **Sprite source and animation metadata:** [PMDCollab/SpriteCollab](https://github.com/PMDCollab/SpriteCollab), with per-animation artist credits in [ATTRIBUTION.md](ATTRIBUTION.md), including **CHUNSOFT** for original game artwork.
- **Pokémon characters and marks:** Nintendo, Creatures Inc., and GAME FREAK inc.

See [CREDITS.md](CREDITS.md) for project acknowledgments and [ATTRIBUTION.md](ATTRIBUTION.md) for per-animation credits, pinned sources, license terms, and modifications. [Asset provenance](assets/provenance.json) records download URLs and SHA256 hashes.

**Noncommercial use only for the bundled sprite material under the upstream CC BY-NC 4.0 policy.** That policy does not clear underlying Pokémon/game artwork or trademark rights. This unofficial fan project is not affiliated with or endorsed by the rights holders or PMDCollab.
