# Opt-in crash reports for a children's game (2026-12-21)

Decision: the owner chose **errors only, opt-in** after reviewing Sentry's agent
setup guide (`https://docs.sentry.io/ai/agent-setup/get-started.md`). That guide's
defaults (tracing, logs, Session Replay) do not fit a game for ~7-year-olds, so
only crash reporting is used, and only after a grown-up opts in.

## Why opt-in and data-minimal

- Children's data gets extra protection (GDPR recital 38 / art. 8, UK Age
  Appropriate Design Code "high privacy by default", COPPA). Default-off and
  data minimisation are the safe reading of all three.
- The project promised "no tracking, no runtime network". Crash reports are the
  one exception, so the promise is kept for everyone who does not opt in.

## What is configured (`src/platform/crash-reports.js`)

| Setting | Value | Why |
|---|---|---|
| Default | off (`store.crashReports = false`) | privacy by default |
| Who can switch it on | grown-ups corner, behind the parental gate | children don't consent |
| SDK loading | dynamic `import('@sentry/browser')` after opt-in, online only | non-opted players never load or contact Sentry |
| `dataCollection` | user info, cookies, headers, bodies, query strings and frame variables off | no personal data |
| Integrations | InboundFilters, FunctionToString, GlobalHandlers, LinkedErrors, Dedupe | no Breadcrumbs, HttpContext (URL/UA), BrowserSession, Replay or Tracing |
| `beforeSend` | drops everything when off; strips user, request, contexts (except runtime), tags, extra, breadcrumbs, frame vars, URL query strings | defence in depth |
| Release / env | `VITE_RELEASE` (git SHA) / `production` | match deployed source maps |
| Source maps | already public on GitHub Pages (`sourcemap: true`) | readable stack traces without an auth token |

## Getting people to opt in without nagging

If nobody ever crashes, nobody sees a prompt, which is the point. When the game
hits a real error of its own code (extension errors, `ResizeObserver` noise and
blocked autoplay are ignored) while reports are off, a calm banner appears, never
during a match (it waits for a menu screen):
"Oops, something went wrong in the game. A grown-up can turn on crash reports to
help us fix it." Buttons: *Grown-ups* (parental gate, then the About section)
and *No thanks* (never shown again). Once per session at most. The triggering
error is kept in memory only and is sent once if the grown-up opts in.

## Sentry project

Organization `rhino-inquisitor-taurgis`, project created with the owner's OK.
The DSN is a public client key; it is injected at build time via the
`VITE_SENTRY_DSN` repository variable in the Pages workflow. Builds without it
have no switch.

## Verified with real events (2026-12-21)

Four test errors were sent to the `pips-pocket-forts` project from the local dev server.

- With `sendDefaultPii: false` alone, and even with `user: { ip_address: null }` plus
  `sdk.settings.infer_ip: 'never'`, Sentry's server still filled in the connection IP and a
  geo lookup (country, region, city). The client cannot prevent this.
- The project's **Prevent Storing of IP Addresses** switch (`scrubIPAddresses`, plus the
  default data scrubber) fixed the IP: event 4 had no IP. The rough country/city from the
  geo lookup is still kept. It is derived before the IP is dropped, and there is no
  project switch for it.
- Contexts held only `trace`; no browser, OS, device or URL data.
- Keep `scrubIPAddresses` on if the project is ever recreated.

## Correction: what the client really sent (2026-12-21)

`@sentry/browser` 11 removed `sendDefaultPii` and collects by default. It also
wrote `sdk.settings.infer_ip: "auto"` over the `never` that `beforeSend` sets, so
the events left with `auto`. That probably explains why the server still filled
in the IP in the test above. `dataCollection.userInfo: false` now makes the SDK
send `never`; `tests/crash-reports.test.js` reads it from the event the real SDK
builds. Not tried again against the Sentry server, so the project switch stays on.

## Correction: what the grown-ups were told (2026-12-22)

The setting said "anonymous error report (code location only: no name, IP, device details or game data)". That
did not match the sections above: the error message and game version are sent too, Sentry sees the connection,
and it keeps a rough country and city. The setting and the privacy line on the About page now say so, in all
16 languages (not yet checked by native readers). A restored backup can no longer switch reports on.

