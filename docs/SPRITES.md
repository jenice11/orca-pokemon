# Importing your own sprites

You can add your own animated characters to Poké crew. Open **Sprites** in the bottom bar, press **Import** (the arrow pointing up) and select **one `.zip` file** that holds one sprite folder. The **i** button next to the title shows a short version of this guide.

Imported sprites appear in the picker next to the built-in Pokémon. They are saved on this computer only (browser storage inside the Orca desktop app). They are not synced and not shared.

## Only a zip is accepted

Loose files are not accepted, so every import works the same way: make a folder, put the data file and the sheets in it, zip the folder, import the zip.

- The importer looks at the first bytes of the file, not its name, so a zip with the wrong extension still works and a text file named `x.zip` is refused.
- RAR, 7z, gzip/tar, bzip2 and xz archives are recognised and refused with "Re-save it as a .zip". Only zip can be read.
- Select exactly one archive per import. Several files, or a zip together with other files, are refused.

## What goes in the zip

| Your folder has | The zip must contain | Result |
| --- | --- | --- |
| Your own art | `pack.json` and the PNG sheets it names | A sprite named by `pack.json` |
| A [PMD SpriteCollab](https://github.com/PMDCollab/SpriteCollab) folder | `AnimData.xml` and the `*-Anim.png` sheets | A sprite named "PMD sprite" (rename it from the **⋯** menu) |

Put only one of the two data files in a zip.

Rules for the zip:

- One sprite per zip. A top-level folder inside the zip is fine, for example `Mochi/pack.json`.
- If the zip contains several folders, the importer uses the shallowest folder that holds `pack.json` or `AnimData.xml`. If two such folders are at the same level it stops and asks you to zip a single folder.
- Only the files next to `pack.json` or `AnimData.xml` are used, not files in sub-folders. Extra files (such as `*-Shadow.png` or `credits.txt`) are ignored. Folders named `__MACOSX` and `.DS_Store` files are ignored.
- Encrypted zips and Zip64 archives are not supported. A damaged entry is reported by name.

## Sprite sheets

A sprite sheet is one PNG with the pictures of one animation side by side. Each picture is a **frame**. All frames of a sheet have the same width and height.

```
walk.png  (4 frames, each 32 × 32 px, so the sheet is 128 × 32 px)
+------+------+------+------+
|  1   |  2   |  3   |  4   |
+------+------+------+------+
```

If a sheet has several rows, a row is a separate version of the animation (for example a different facing direction). You tell the importer which row to use, and the panel draws that row as it is; it does not flip the picture.

In the list of imported sprites, hover a sprite's name to see a tooltip such as **Frames: walk 4 · idle 2 · sleep 2**. It shows how many frames each animation has: a 4-frame walk cycle, a 2-frame idle and a 2-frame sleep. If these numbers look wrong, the frame size or column count in your data is wrong.

Use PNG files with a transparent background. The size on screen is fitted automatically from the visible pixels unless you give a `scale`.

## `pack.json`

One pack is one character. It needs `walk`, `idle` and `sleep`. Any other animation you add can be chosen for any agent state in the **Animations** menu (see below).

```json
{
  "name": "Mochi",
  "scale": 2,
  "animations": {
    "walk":  { "file": "walk.png",  "width": 32, "height": 32, "columns": 4, "row": 0, "durations": [100, 100, 100, 100] },
    "idle":  { "file": "idle.png",  "width": 32, "height": 32, "columns": 2, "row": 0, "durations": [400, 400] },
    "sleep": { "file": "idle.png",  "width": 32, "height": 32, "columns": 2, "row": 1, "durations": [600, 600] }
  }
}
```

| Field | Meaning |
| --- | --- |
| `name` | Display name, 1 to 40 characters. |
| `scale` | Optional size multiplier. Without it the panel fits the sprite to about 50 px tall and 88 px wide. |
| `file` | A PNG in the same folder of the zip. Animations may share a file and use different `row`s. |
| `width`, `height` | One frame in pixels (1 to 256). The sheet must be exactly `width × columns` pixels wide and tall enough for `row`. |
| `columns` | Number of frames in the row (1 to 64). |
| `row` | Which row of the sheet to use, counting from 0. |
| `durations` | How long each frame shows, in milliseconds. Exactly one number per column. |

Unknown keys are rejected so typos do not pass silently.

### Extra animations (Animations menu)

Add more entries under `animations`, with the same fields as `walk`:

```json
"Hop": { "file": "hop.png", "width": 32, "height": 32, "columns": 4, "row": 0, "durations": [80, 80, 80, 80] }
```

- The name is what the Animations list shows: 1 to 24 letters, digits, spaces, `-` or `_`, starting with a letter or digit. `walk`, `idle`, `sleep`, `shock`, `tumble` and `tumbleback` are taken, and two names that differ only in capital letters count as the same.
- In `pack.json` an extra animation is a plain loop that plays in place. It does not turn or tumble.
- Each one is sized to fit the same 88 × 50 px box as the other animations.
- A sheet that is missing, too big, not a PNG, too small for its `row`, empty or over the 1 MB limit is skipped, and the message says how many were skipped. The required `walk`, `idle` and `sleep` sheets still fail the whole import.

## PMD SpriteCollab folders

Zip a sprite folder that holds `AnimData.xml` and its `*-Anim.png` sheets.

- `Walk`, `Idle` and `Sleep` are required. `CopyOf` entries in `AnimData.xml` are followed.
- Walk uses row 2 of its sheet and the other animations use row 0, the same as the bundled sprites. Durations are read in 1/60 second ticks.
- Every other animation that has its own sheet in the zip can be imported (see Choosing what to import) and then appears in the **Animations** list, by name, with Walk, Idle, Sleep and the rest. Names that are aliases (`CopyOf`) are hidden, and animations listed in `AnimData.xml` without a sheet in the zip are ignored.
- A normal animation loops in place on row 0, scaled to fit. `Shock` turns through 8 directions and needs 8 rows. `Tumble` and `TumbleBack` travel together as one **Tumble** choice and need at least 2 frames each; they only count as a pair when both are in the zip.
- A sheet that is too big, not a PNG, does not match `AnimData.xml`, is empty, does not fit its Shock or Tumble rule, or would push the sprite over 1 MB is skipped, and the message says how many. If the zip has no other sheets, the sprite imports with only Walk, Idle and Sleep and the message says so.

## Limits

- PNG only, up to 256 KB per sheet and 1 MB for all sheets of one sprite, up to 2048 px on each side.
- `pack.json` up to 64 KB, `AnimData.xml` up to 256 KB, a `.zip` up to 64 MB.

## Choosing what to import

If the zip has animations besides Walk, Idle and Sleep, picking it opens a prompt before anything is stored:

- **Import everything** keeps every usable animation, up to the 1 MB limit. It is the one-step import.
- **Choose animations…** opens a list with a thumbnail, frame count and size for each animation. Walk, Idle and Sleep are always kept. Every other animation starts unticked.
  - **Select all** ticks every usable animation that still fits the 1 MB limit, and becomes **Clear**.
  - The filter box hides rows by name. Ticks stay when rows are hidden.
  - An animation that cannot be used is locked and says why (for example "over 256 KB"). One that would pass the 1 MB limit is locked until you untick another.
  - The total shows what the sprite will use of the 1 MB.
- The back arrow on the first card, **Cancel** in the animation list, or closing the menu stores nothing. The back arrow in the animation list only goes back one step.

Only the animations you keep are stored. The zip itself, unchosen sheets and `AnimData.xml` are not. The zip is read once so the list can show thumbnails, and that copy is dropped when you leave the page.

Importing the same zip with a different choice makes a separate sprite. The same choice again is already imported. A zip with nothing beyond Walk, Idle and Sleep imports at once with no prompt.

## Managing imports

- **Rename:** press the **⋯** button of the sprite, choose **Edit name**, type a name, press the check (or Enter). Escape cancels.
- **Delete:** press the **⋯** button, choose **Delete**, then press it once more when it says **Delete?**. Agents that used the sprite go back to their default Pokémon, and any agent-kind default (the star in the picker) that named it is cleared. An agent's own choice is remembered, so importing the same zip again brings the sprite back for that agent.
- Importing the same content again does nothing. The same name with different content is a separate sprite.
- **Customize:** press the **⋯** button and choose **Customize** to open that sprite's Customize page, and the back arrow to return. A change saves at once and every agent card that shows the sprite updates.
  - **Speed** (0.5×, 0.75×, 1×, 1.5×, 2×) changes how fast the animation frames play. Tumble keeps its 3.6 second trip.
  - **Work, Blocked, Waiting and Done animation** are what the sprite plays by default in each agent state. The built-in defaults are Shock (or Walk if the sprite has no Shock), Idle, Idle and Sleep. Any animation of the sprite can be used for any state.
  - The reset arrow returns everything to the defaults.
  - Settings belong to the sprite, not to one agent, and only imported sprites have them. They are saved by sprite, so importing the same zip again brings them back.
  - An agent can still choose its own animation for a state in the Poké Ball popup (**Animations**). That choice wins over the sprite default, and the sprite's default carries a **default** tag in that list.
  - If a saved animation is no longer in the sprite, the state plays its built-in default.

## Messages and what to do

| Message | What to do |
| --- | --- |
| Select one .zip archive of the sprite folder. Loose files are not accepted. | Zip the folder and select the zip. |
| RAR / 7z / gzip / tar / bzip2 / xz archives are not supported. Re-save it as a .zip. | Create a zip instead. |
| The zip has no pack.json or AnimData.xml. | Put the data file next to the sheets in the zip. |
| The zip has both pack.json and AnimData.xml. | Keep only one of them. |
| The zip holds more than one sprite folder. | Zip a single folder. |
| … extra animations skipped. | Some optional sheets were not usable. The sprite itself imported; check those sheets against the limits above. |
| No Work animations: the zip has no sheets besides Walk, Idle and Sleep. | Add more sheets to the zip if you want more animations to choose from. |
| Missing walk.png. | A sheet named in the data is not in the zip folder. |
| `walk.png`: needs width × columns = 128 px, but the image is … px wide. | The frame width or column count does not match the PNG. |
| … durations / columns | The number of durations must equal the number of columns. |
| … is 300 KB; each sheet may be at most 256 KB. | Make the PNG smaller (fewer or smaller frames, or optimize it). |
| … is fully transparent | The row you chose has no visible pixels. Check the `row` number. |
| … the zip entry is damaged | The zip is corrupt. Create it again. |

## Rights

You are responsible for having the right to use any art you import. Imported sprites stay on your computer and are never uploaded by the plugin. The bundled Pokémon sprites come from PMD SpriteCollab (see `CREDITS.md`) and are not covered by this guide.
