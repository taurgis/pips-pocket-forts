// The only Sentry entry point: named re-exports so the bundler tree-shakes
// Replay, Feedback, tracing and web-vitals out of the opt-in chunk (they are
// never used, and Feedback needs <dialog>.showModal, above the iOS 15 floor).
export { init, captureException, getClient } from '@sentry/browser';
