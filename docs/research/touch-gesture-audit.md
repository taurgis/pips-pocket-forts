# Touch, pinch and trackpad audit (2026-12-21)

Deep audit of `src/input/GameInput.js`, the camera in `BoardScene.js`, the
canvas rect cache in `Engine.js`, `index.html` and the touch CSS against
Pointer Events best practice. Edge cases were simulated with real
`BoardScene` + `GameInput` in Node (drift measured in px).

Sources: [MDN Pointer events / pinch zoom](https://developer.mozilla.org/docs/Web/API/Pointer_events/Pinch_zoom_gestures),
[MDN touch-action](https://developer.mozilla.org/docs/Web/CSS/touch-action),
[WebKit: iOS 10 interaction changes](https://webkit.org/blog/7367/new-interaction-behaviors-in-ios-10/) (user-scalable=no ignored),
[WebKit: more responsive tapping](https://webkit.org/blog/5610/more-responsive-tapping-on-iOS/),
[WebKit bug 145214](https://bugs.webkit.org/show_bug.cgi?id=145214) / Chromium ctrl+wheel pinch,
[Pinch me, I'm zooming](https://dev.to/danburzo/pinch-me-i-m-zooming-gestures-in-the-dom-a0e) (Safari gesture events),
[HTML: activation-triggering events](https://html.spec.whatwg.org/multipage/interaction.html#activation-triggering-input-event).

## Fixed

| Issue | Before | After |
|---|---|---|
| Two-finger twist rotated around the screen centre | map slid ~140 px under the fingers | turns around the finger midpoint (`rotateBy(yaw, pitch, ax, ay)`); only the deliberate 0.15 rad deadzone remains |
| Trackpad pinch (ctrl+wheel) | 2× pinch → 1.09× zoom, centre-anchored | ≈2× (`exp(-deltaY/100)`), around the cursor; mouse wheel also cursor-anchored |
| Safari macOS trackpad pinch (`gesturechange`) | zoomed the page | zooms the camera; page never zooms |
| Wobbly tap on a fort (7–12 px) | deselected / "not yours yet" | touch uses the 12 px slop for stream and hold too, so tap-tap works |
| Fast pinch lost the excess of the per-event clamp | content gap 234 px vs fingers 270 px | zoom follows the spread since the gesture engaged (270 = 270) |
| iOS page zoom from a pinch on the HUD | page could zoom and get stuck (canvas blocks the way back) | `touch-action: none` on HUD/camera in a match + `gesturestart` guard while playing; menus keep pinch-zoom (accessibility) |
| Audio unlock on touch | only on `pointerdown` (not an activation event for touch) | also on `pointerup` |
| Second finger: release + recapture of the first | latent lostpointercapture crash | hand over without releasing; guard in `startTwoFinger` |
| Small-landscape camera grid | 44 px columns, 48 px buttons | 48 px columns |

## Kept on purpose

- A second finger on a held neutral/enemy fort becomes a deliberate two-finger
  camera gesture (both fingers must travel 12+ px). One finger never pans from
  a fort.
- When one finger of a pinch lifts, the other does nothing until pressed again
  (no surprise pan for kids).

## Already correct

Pointer capture + `pointercancel`/`lostpointercapture`/blur/visibility cleanup;
pinch/pan anchors exact (0.0 px drift); two-finger confirm gate re-bases (no
jump); stream drags never stolen; `touch-action:none`, `overscroll-behavior`,
callout/selection/context-menu guards on the canvas; no per-move layout reads
or allocations; keyboard camera controls; reduced motion for camera tweens.
