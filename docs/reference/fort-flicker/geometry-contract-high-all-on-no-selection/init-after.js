
localStorage.setItem('pip-pocket-forts.v2', "{\"unlocked\":120,\"qualityMode\":\"high\",\"locale\":\"en\",\"reducedMotion\":false,\"coachSeen\":true}");
if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}
