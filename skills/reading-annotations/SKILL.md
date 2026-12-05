---
name: reading-annotations
description: "Use when a user message contains an image-annotate legend."
version: 0.1.0
author: Hermes Agent
license: MIT
---

# Reading an annotated image

A user turn that starts with `[image-annotate]` carries an image plus a
numbered legend. The numbers on the image are the user's own regions.

- Treat the drawn ink and the numbered badges as **pointers**, not as picture
  content to describe. Do not OCR the annotations back to the user.
- Act on each region by its number. `[Edit]` means change exactly that area;
  `[Remove]` means remove it; `[Keep]` means do not change it even if another
  instruction seems to touch it; `[Ask]` means answer a question about it
  instead of editing; `[Other]` follows the note.
- The legend's final line is JSON: `[{"n":1,"intent":"edit","box":[x,y,w,h],"note":"…"}]`.
  `box` is in ORIGINAL image pixels, top-left origin. Use it for crops, masks
  or coordinate-precise edits instead of guessing from the rendered size.
- The "Overall request" line applies to the whole image and wins over a
  region's default when they conflict only in wording, not in scope.