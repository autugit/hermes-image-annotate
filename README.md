# Image Annotate for Hermes Desktop

Click any image in a Hermes Desktop chat, draw over it with a mouse, trackpad,
touch screen or pen, and send the annotated image plus a numbered legend in the
same message. The model gets both the picture and an explicit list of what each
number means.

## Requirements

- Hermes Desktop 0.23.0 or newer.
- The desktop half of a unified plugin is **opt-in**: after installing, open
  **Settings → Plugins** (or **Capabilities → Plugins**) and enable
  **Image Annotate**.

## Install

```bash
hermes plugins install https://github.com/autugit/hermes-image-annotate
```

Or drop this folder into `~/.hermes/plugins/image-annotate`. The desktop half is
served from `desktop/plugin.js`; there is no build step.

## Usage

1. Click an image in any chat. Images smaller than 120×80 px are ignored, so
   avatars and icons do not trigger the editor. **Option-click (⌥)** still
   opens Hermes' own image viewer.
2. Draw with pen, box, ellipse or arrow, or erase. Pick a colour and stroke
   width; the toolbar stays compact so the picture gets the space.
3. Each new shape gets a number. The bottom drawer lists every region; set an
   intent (`edit`, `remove`, `keep`, `ask`, `other`) and a short note per
   region, plus an optional overall request.
4. Press **Insert into composer**. The draft receives a marker and the legend.
5. Add anything else you want to say, then send. The composited PNG is attached
   to that turn and the legend travels with it.

The editor is also reachable from the status-bar **Annotate** chip and the ⌘K
command palette. Opened that way it starts empty and accepts a **drop**, a
**paste** (⌘V) or **Choose image…** — the same editor, no chat image needed.

### Zoom and pan

- **Trackpad pinch** zooms the canvas about the pointer; a plain two-finger
  swipe pans it. The toolbar's − / + buttons, the percentage readout and **1:1**
  still work, and pinch shares their 25 %–400 % range (relative to the fitted
  size).
- The picture is painted into one `<canvas>` at the image's own resolution
  (longest edge capped at 4096 px), so zooming in shows real pixels rather than
  a re-scaled thumbnail.

## What the model receives

- The composited PNG: the original picture plus your marks.
- A text legend, for example:

  ```
  1. [intent.edit] Translate the heading
  2. [intent.edit] Shrink the list
  Region data (original-image pixels, top-left origin):
  [{"n":1,"box":[327,120,171,70],"note":"Translate the heading"}, ...]
  ```

- Region boxes are in **original image pixels**, even when the editor
  downscales its canvas (the longest edge is capped at 4096 px).

## Privacy and disclosure

- **Local by default.** The clicked image is read into an offscreen canvas;
  drawing and compositing happen in the renderer. The plugin itself uploads
  nothing.
- **Network.** Only when the clicked image is an `http(s)` URL does the plugin
  ask the active gateway's `/api/media/proxy` for its bytes — the same proxy
  Hermes' own image viewer uses — so the canvas is not tainted by a
  cross-origin paint. No other network calls, no telemetry.
- **Storage.** Pressing *Insert into composer* writes the composited PNG to the
  app's local image store with a timestamped name
  (`annotated-YYYYMMDD-HHMMSS.png`) and keeps it as a pending attachment for
  30 minutes. The file remains in the store until you remove it. It is uploaded
  only when you send the message, as a normal attachment.
- **No credentials**, no third-party services, no environment variables.
- **Click interception.** One capture-phase `click` listener on `document`
  detects images inside the documented `[data-chat-surface]` container that are
  at least 120×80 px. It opens the plugin's own modal; it does not modify,
  restyle, hide or re-render the chat. Option-click bypasses it.
- **Desktop bridge.** The media proxy and the image store are reached through
  `window.hermesDesktop.api` / `saveImageBuffer`, the same calls Hermes' core
  composer uses; the plugin SDK does not expose equivalents today. The catalog's
  `desktop surface` check reports these calls as warnings; they are listed here
  for reviewers.
- **No DOM reach.** The plugin does not query `data-slot`, `data-testid`,
  `data-sidebar` or `data-tour`, does not patch prototypes, and does not use
  `eval`, `new Function` or dynamic `import()`.

## Limits

- Desktop only; not available in the CLI, TUI, web dashboard or messaging
  platforms.
- Longest canvas edge 4096 px; larger images are downscaled once.
- Split view: clicking an image in a non-focused tile opens the editor, but the
  legend is inserted into the focused session's composer.
- Remote gateways: the PNG is saved locally and uploaded as an attachment.
- A pending attachment expires after 30 minutes; insert it again if you take
  longer.

## Development

```bash
node --check desktop/plugin.js
hermes plugins validate . --json
```

`desktop/plugin.js` is plain ESM. `skills/reading-annotations/SKILL.md` is the
model-facing instruction for reading the legend; `__init__.py` registers it.

## License

MIT — see [LICENSE](LICENSE).
