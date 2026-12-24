# Touch play and older devices

Research behind two changes in December 2026: picking forts with a finger on
tablets and phones, and starting "Auto" graphics at Balanced (never High) on
older iPhones and iPads.

## The problem

On a tablet, a child who pressed just beside their fort (not on the building)
started a camera pan instead of a troop drag. A finger is blunt and hides
what it presses, so the "exact 3D hit" that works well for a mouse misses a lot
on touch. Panning the map by accident is confusing and annoying.

## What the sources say

- **Children need bigger targets.** Nielsen Norman Group recommends at least
  2 cm x 2 cm touch targets for young children, about four times the adult
  minimum of 1 cm. Their motor control is still developing.
  ([NN/g, children's physical development](https://www.nngroup.com/articles/children-ux-physical-development/),
  [NN/g, touch target size](https://www.nngroup.com/articles/touch-target-size/))
- **The hit area may be bigger than the picture.** Android's TouchDelegate and
  the 48 dp minimum are the standard way to keep a small visual but a large
  touch zone. Google's kids' app guidance asks for big touch targets and
  simple gestures.
  ([Android, touch target size](https://support.google.com/accessibility/android/answer/7101858),
  [Google, designing for kids](https://developers.google.com/building-for-kids/designing-engaging-apps))
- **Spacing matters as much as size.** Neighbouring targets cause wrong taps,
  so a touch radius must choose the *nearest* candidate, not the first one.
  ([Smashing Magazine](https://www.smashingmagazine.com/2012/02/finger-friendly-design-ideal-mobile-touchscreen-target-sizes/))
- **Tap, drag and pan need a clear state machine.** Use a touch-slop distance
  before a press becomes a pan. Use screen coordinates, because they reflect
  what the hand physically does. A touch that starts on a game object stays
  with that object until release.
  ([Touch controls for mobile games](https://cursa.app/en/page/touch-controls-for-mobile-games-input-patterns-and-feedback),
  [RTS devlog: input and gestures](https://www.construct.net/en/blogs/ashleys-blog-2/rts-devlog-input-gestures-1602),
  [Unity: panning selects objects](https://discussions.unity.com/t/when-panning-camera-the-objects-get-selected-drag-threshold-fix-did-not-work/812897))

## What the game does now (`src/input/GameInput.js`)

1. **Touch radius of 56 CSS px around every fort's centre on screen**
   (`TOUCH_RADIUS`). On an iPad that is a zone about 2 cm wide, the size
   recommended for young children. The 3D hit test still wins when it hits.
   When it misses, the nearest fort inside the radius is used. This works
   in screen space, so it works at every zoom level and camera angle.
2. **The intent decides which fort a near miss picks.** With a fort already
   selected, a near miss first looks for a valid target (tap-tap). Otherwise it
   looks for one of your own forts to drag from. Enemy and neutral forts never
   steal a press that could start your drag. Only when nothing is near does the
   press become a pan.
3. **A larger pan slop on touch:** 12 px instead of 5 px (Android's touch slop
   is 8 dp), so a wobbly finger does not move the map.
4. **Dropping a drag:** releasing near a valid target sends troops there. While
   dragging, the line snaps to a target within the same screen radius.
5. **The mouse is unchanged:** exact picking and the 5 px pan threshold.

Already in place and kept: a second finger never steals a running troop drag,
`touch-action: none` on the canvas, and tap-tap as an alternative to dragging.

Found later (2026-12-24, headless Chromium with real touch input):

- **`touch-action: none` does not stop a fling.** After a quick swipe over the
  board the next tap, on a button too, only ended the fling and never clicked.
  The canvas now stops `touchmove` as well.
- **A long press is timed by the finger, not by the timer.** On a busy page the
  timer of the restart button can run before a release that is waiting. It
  waits one frame first, and the time between press and release decides.

## Older devices

- Safari exposes no `navigator.deviceMemory`, and it clamps
  `navigator.hardwareConcurrency` for privacy, so neither tells you the speed.
  GPU benchmarking through WebGL on iOS was tried by 51Degrees and parked as
  unreliable.
  ([caniuse hardwareConcurrency](https://caniuse.com/hardwareconcurrency),
  [51Degrees, GPU benchmarking](https://51degrees.com/blog/gpu-benchmarking-and-device-detection))
- **What works: the iOS version.** A device still on iOS 15 or older is almost
  always one that Apple stopped updating (iPhone 6s/7/SE 1st gen, iPad Air 2,
  iPad mini 4 and older). iOS 16-17 is the next group (iPhone 8/X, iPad 5th and
  6th gen). A 320 px-wide iPhone (SE 1 / 5s) counts as old whatever version it
  reports.
- **Measure at runtime.** The existing frame-rate scaler in `QualityManager`
  still corrects any wrong guess downwards.

### What the game does now (`src/platform/device-class.js`)

| Device | Auto starts at | Auto may climb to |
|---|---|---|
| iOS <= 15, or a 4-inch iPhone | Balanced | Balanced |
| iOS 16-17 | Balanced | High (if frames stay smooth) |
| Anything else | generic guess | High |

An iPad web app can call itself a Mac and name no version. It counts as iOS 15
or older when the browser lacks `Array.prototype.toSorted` (Safari 16), so that
an iPad Air 2 does not climb to High. Read from the code, not seen on a device.

The game owner chose Balanced rather than Battery saver for older devices, so
they keep shadows and outlines on the forts. If the frame rate still drops,
Auto steps down to Battery saver by itself (no shadows, pixel ratio 1, no ink
outlines, fewer particles). Choosing High, Balanced or Battery saver by hand
in Settings always overrides the ceiling.

## Possible next steps

- Cap the frame rate at 30 fps on battery saver. This saves a lot of power,
  but troop drags would feel less smooth, so test it on a real device first.
- Pause rendering on the main menu when nothing moves.
