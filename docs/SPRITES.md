# Importing your own sprites

You can add your own animated characters to Poké crew. Open **Sprites** in the bottom bar, press the upload button (the arrow pointing up) and select **one `.zip` file** that holds one sprite folder. The **i** button next to the title shows a short version of this guide.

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
| A [PMD SpriteCollab](https://github.com/PMDCollab/SpriteCollab) folder | `AnimData.xml` and the `*-Anim.png` sheets | A sprite named "PMD sprite" (rename it with the pencil) |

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

In the list of imported sprites, a line such as **Frames: walk 4 · idle 2 · sleep 2** shows how many frames each animation has: a 4-frame walk cycle, a 2-frame idle and a 2-frame sleep. If these numbers look wrong, the frame size or column count in your data is wrong.

Use PNG files with a transparent background. The size on screen is fitted automatically from the visible pixels unless you give a `scale`.

## `pack.json`

One pack is one character. It needs `walk`, `idle` and `sleep`.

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

Unknown keys are rejected so typos do not pass silently. Work animations are not supported for `pack.json` packs.

## PMD SpriteCollab folders

Zip a sprite folder that holds `AnimData.xml` and its `*-Anim.png` sheets.

- `Walk`, `Idle` and `Sleep` are required. `CopyOf` entries in `AnimData.xml` are followed.
- Walk uses row 2 of its sheet and the other animations use row 0, the same as the bundled sprites. Durations are read in 1/60 second ticks.
- If the sheets for `Shock`, `Tumble` and `TumbleBack` are also in the zip, the sprite gets the **Work** menu. Otherwise it imports without Work, and the message says so.

## Limits

- PNG only, up to 256 KB per sheet and 1 MB for all sheets of one sprite, up to 2048 px on each side.
- `pack.json` up to 64 KB, `AnimData.xml` up to 256 KB, a `.zip` up to 64 MB.

## Managing imports

- **Rename:** press the pencil, type a name, press the check (or Enter). Escape cancels.
- **Delete:** press the trash button, then the red button once more. Agents that used the sprite go back to their default Pokémon. The choice is remembered, so importing the same zip again brings the sprite back.
- Importing the same content again does nothing. The same name with different content is a separate sprite.

## Messages and what to do

| Message | What to do |
| --- | --- |
| Select one .zip archive of the sprite folder. Loose files are not accepted. | Zip the folder and select the zip. |
| RAR / 7z / gzip / tar / bzip2 / xz archives are not supported. Re-save it as a .zip. | Create a zip instead. |
| The zip has no pack.json or AnimData.xml. | Put the data file next to the sheets in the zip. |
| The zip has both pack.json and AnimData.xml. | Keep only one of them. |
| The zip holds more than one sprite folder. | Zip a single folder. |
| Missing walk.png. | A sheet named in the data is not in the zip folder. |
| `walk.png`: needs width × columns = 128 px, but the image is … px wide. | The frame width or column count does not match the PNG. |
| … durations / columns | The number of durations must equal the number of columns. |
| … is 300 KB; each sheet may be at most 256 KB. | Make the PNG smaller (fewer or smaller frames, or optimize it). |
| … is fully transparent | The row you chose has no visible pixels. Check the `row` number. |
| … the zip entry is damaged | The zip is corrupt. Create it again. |

## Rights

You are responsible for having the right to use any art you import. Imported sprites stay on your computer and are never uploaded by the plugin. The bundled Pokémon sprites come from PMD SpriteCollab (see `CREDITS.md`) and are not covered by this guide.
