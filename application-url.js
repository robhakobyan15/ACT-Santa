(function () {
  const approvedHosts = new Set([
    "actcollege.am",
    "www.actcollege.am",
    "portal.actcollege.am"
  ]);

  window.safeACTApplicationUrl = function safeACTApplicationUrl(value) {
    if (typeof value !== "string" || !value || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return null;
    if (value.startsWith("#")) return value.length > 1 && !value.startsWith("##") ? value : null;
    if (value.startsWith("/") && !value.startsWith("//")) {
      try {
        const resolved = new URL(value, window.location.origin);
        return resolved.origin === window.location.origin ? value : null;
      } catch {
        return null;
      }
    }
    try {
      const resolved = new URL(value);
      if (resolved.protocol !== "https:" || resolved.username || resolved.password) return null;
      if (!approvedHosts.has(resolved.hostname.toLowerCase())) return null;
      return resolved.href;
    } catch {
      return null;
    }
  };
})();
