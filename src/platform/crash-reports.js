// Opt-in crash reports (Sentry), designed for a game played by children.
//
// - OFF by default. Only a grown-up can turn it on (grown-ups corner, behind
//   the parental gate). Without a build-time DSN the switch is not shown.
// - The SDK is not in the main bundle: it is fetched with a dynamic import
//   only after opt-in, so players who never opt in never load it.
// - Errors only: no tracing, logs, Session Replay or user feedback.
// - No personal or device data: dataCollection is switched off, no HttpContext
//   (user agent / page URL headers), no user, no breadcrumbs that could carry
//   text, and every event is scrubbed again in beforeSend.
// - Turning it off stops sending immediately (beforeSend drops everything)
//   and closes the client.

const DSN = (import.meta.env && import.meta.env.VITE_SENTRY_DSN) || '';
const RELEASE = (import.meta.env && import.meta.env.VITE_RELEASE) || undefined;

let enabled = false;
let loading = null;
let sentry = null;
// The first error seen while reports are off, kept in memory only (never
// stored): if a grown-up opts in right after the prompt, it is sent once.
let pendingError = null;
let pendingSent = false;

/** Whether this build can send crash reports at all (a DSN was baked in). */
export function crashReportsAvailable() {
  return Boolean(DSN);
}

/**
 * Strip everything that is not needed to fix a crash. Exported for tests.
 * @param {Record<string, any>} event
 */
export function scrubEvent(event) {
  if (!event || typeof event !== 'object') return event;
  // No user at all, and an explicit null IP: with `user` missing, Sentry's
  // server falls back to the connection's IP ("{{auto}}") and stores it plus a
  // geo lookup. A null ip_address tells it not to infer one.
  event.user = { ip_address: null };
  // Relay's own switch for IP inference on browser events.
  event.sdk = { ...(event.sdk || {}), settings: { ...(event.sdk?.settings || {}), infer_ip: 'never' } };
  delete event.request;
  delete event.server_name;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.tags;
  if (event.contexts) {
    // Keep only the runtime name/version Sentry needs to group JS errors.
    event.contexts = event.contexts.runtime ? { runtime: event.contexts.runtime } : {};
  }
  // Stack frame file names are our own public script URLs; drop query strings.
  for (const exception of event.exception?.values || []) {
    for (const frame of exception.stacktrace?.frames || []) {
      if (typeof frame.filename === 'string') frame.filename = frame.filename.replace(/[?#].*$/, '');
      if (typeof frame.abs_path === 'string') frame.abs_path = frame.abs_path.replace(/[?#].*$/, '');
      delete frame.vars;
    }
  }
  return event;
}

/** Sentry options for this game. Exported for tests. */
export function sentryOptions() {
  // No BrowserSession (no session pings), Breadcrumbs or HttpContext (URL/UA).
  const keep = new Set(['InboundFilters', 'FunctionToString', 'GlobalHandlers', 'LinkedErrors', 'Dedupe']);
  return {
    dsn: DSN,
    release: RELEASE,
    environment: import.meta.env?.MODE || 'production',
    // Sentry 11 ignores the old sendDefaultPii and collects everything that is
    // not switched off here.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    },
    maxBreadcrumbs: 0,
    sendClientReports: false,
    integrations: (defaults) => defaults.filter((integration) => keep.has(integration.name)),
    beforeBreadcrumb: () => null,
    beforeSend: (event) => (enabled ? scrubEvent(event) : null),
  };
}

/**
 * Apply the grown-up's choice. Safe to call often; loads the SDK at most once.
 * @param {boolean} on
 */
export async function setCrashReports(on) {
  enabled = Boolean(on) && crashReportsAvailable();
  if (!enabled) {
    if (sentry) {
      const client = sentry.getClient?.();
      sentry = null;
      loading = null;
      try { await client?.close?.(0); } catch { /* already closed */ }
    }
    return false;
  }
  if (sentry) { flushPending(); return true; }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  loading ||= import('./crash-sdk.js').then((module) => {
    if (!enabled) return null;
    module.init(sentryOptions());
    sentry = module;
    flushPending();
    return module;
  }).catch(() => { loading = null; return null; });
  return Boolean(await loading);
}

function flushPending() {
  if (!sentry || !pendingError || pendingSent) return;
  pendingSent = true;
  try { sentry.captureException(pendingError); } catch { /* best effort */ }
}

/**
 * Decide whether a window error/rejection is a real crash of our game code
 * (not a browser extension, a blocked script load or benign browser noise).
 * Exported for tests.
 * @param {unknown} error
 * @param {string} [filename]
 * @param {string} [origin]
 */
export function isGameCrash(error, filename = '', origin = '') {
  if (!(error instanceof Error)) return false;
  const message = String(error.message || '');
  if (/ResizeObserver loop|Script error\.?$|AbortError|The play\(\) request was interrupted|NotAllowedError/i.test(message)) return false;
  if (error.name === 'AbortError' || error.name === 'NotAllowedError') return false;
  if (filename && origin && !filename.startsWith(origin)) return false; // extensions, other sites
  if (/(chrome|moz|safari(-web)?)-extension:\/\//.test(String(error.stack || ''))) return false;
  return true;
}

/**
 * Watch for crashes. While reports are off and this build can send them,
 * `onCrashWhileOff` is called once per session so the UI can invite a
 * grown-up to opt in. When reports are on, Sentry's own handlers report.
 * @param {{ onCrashWhileOff?: () => void, target?: Window }} [options]
 */
export function watchForCrashes({ onCrashWhileOff, target = typeof window !== 'undefined' ? window : null } = {}) {
  if (!target || !crashReportsAvailable()) return () => {};
  let notified = false;
  const origin = target.location?.origin || '';
  const handle = (error, filename) => {
    if (enabled || !isGameCrash(error, filename, origin)) return;
    if (!pendingError) pendingError = error;
    if (notified) return;
    notified = true;
    onCrashWhileOff?.();
  };
  const onError = (event) => handle(event.error, event.filename);
  const onRejection = (event) => handle(event.reason, '');
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
