// Development compatibility entry for older direct `/sw.js` registrations.
// The app registers VitePWA's worker through `virtual:pwa-register` (src/platform/pwa.js).
// Development serves that generated worker at `/dev-sw.js?dev-sw`; production
// builds generate `dist/sw.js` and do not use this source file. Keep this shim
// free of a second precache manifest so there is one owner of offline policy.
importScripts('./dev-sw.js?dev-sw');
