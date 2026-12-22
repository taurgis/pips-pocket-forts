# Settings & parental-control screen UX (R-settings, 2026-12-21)

Goal: a settings dialog that works on a 390 px phone, a tablet and a desktop, for kids ~7+ (many pre-readers) and a grown-ups corner behind the math gate.

## Findings

1. **Group and limit.** Android's settings guidelines: group related items under headers, put frequently used first, keep to ~10-15 items per screen, hide rarely used items behind a sub-screen ("Advanced" only when ≥3 items hide), destructive actions last, plain non-technical labels. <https://source.android.com/docs/core/settings/settings-guidelines>, <https://developer.android.com/design/ui/mobile/guides/patterns/settings>
2. **Master–detail on wide screens.** Android recommends the canonical *list-detail* layout for settings on large screens (overview = list, detail = pane) and warns against stretching single-pane rows to full width (use a max width). Same content on phones becomes a list that drills into a pane. → we use one markup: sidebar + pane ≥ 900 px, a 2–3 column tab grid + one pane below it on phones (one pane at a time = progressive disclosure, no long scroll).
3. **Touch targets.** WCAG 2.2 SC 2.5.8 minimum 24 px; Apple HIG 44 pt; Material 48 dp. We keep ≥ 44 px everywhere and 76–88 px for child tiles (kids' motor precision is lower). <https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html>, <https://developer.apple.com/design/human-interface-guidelines/accessibility>
4. **Toggles vs pickers.** Binary, immediately applied → switch (role="switch", `aria-checked`), visible On/Off text so state is not colour-only; 3–5 mutually exclusive choices → segmented buttons with `aria-pressed`. No Save button: changes apply at once (iOS/Android convention).
5. **Kids' apps.** Child-facing settings should be few, icon-led, big, and not require reading; adults' settings sit behind a parental gate (adult-level task such as a math problem) and before any outbound link. Apple Kids category: parental gates required before links out / purchases. <https://developer.apple.com/app-store/parental-gates/>, <https://developer.apple.com/kids/>
6. **Parental-control patterns.** Apple Screen Time, Google Family Link and Nintendo's parental-controls app share: time limits as the headline setting, a per-day usage readout ("played today"), clear grown-up/child separation (GNOME's parental-controls design page also separates parent surface from child's "time left" view), settings grouped by topic, and a deliberate confirmation for destructive actions. <https://support.apple.com/guide/child-safety/k6zl0kw9zbgr/web>, <https://wiki.gnome.org/Design/OS/ParentalControls>, <https://www.nintendo.com/ph/hardware/switch/parentalcontrols/index.html>
7. Not found online in this round: kidSAFE certification criteria (search returned nothing); we rely on the existing `parental-controls.md` (privacy, no outbound link for kids).

## Decisions

- **Child panel** (`renderSettings`): 3 cards — *Sound & voice* (sound, read-aloud), *Play comfortably* (calm motion, left-handed), *Language* (4 buttons). 2-column tiles with icon + short label + On/Off pill; grown-ups entry is a dashed secondary row, Done is the only primary button. Fits 390×844 without scrolling.
- **Grown-ups corner** (`renderGrownups`): sections Play time · The game · Saves (+ separate red **Danger zone** with reset → gate → confirm page) · Accessibility (same four switches with help text) · About & support (licences; the coffee link exists **only** here). Sidebar ≥ 900 px, tab grid on phones.
- **Phone top bar**: language picker and install button fold away at ≤ 700 px (both live in settings / grown-ups), so read-aloud, sound, album and the gear fit in one row; island-of-the-day stays as the dock pill.
  - *Changed 2026-12-22:* with five buttons the row still lay over the game's name, so at ≤ 400 px the fort mark is hidden and only the name stays. Messages on the start screen of a phone appear at the bottom, not over the headline.
- *Changed 2026-12-22:* help lines, section headings and tabs in settings and the grown-ups corner were 10-11 px and
  are now 12-13 px; the save boxes use 16 px so iOS does not zoom into them. Calm motion shows "set by this device"
  (and cannot be switched off here) when the device asks for reduced motion. On screens up to 700 px high the
  grown-ups corner leaves out the Pip picture, to leave room for the settings.
- Focus: visible ink + yellow ring on all modal controls; existing focus trap and Escape untouched.
